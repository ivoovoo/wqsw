import asyncio
import logging
import os
from typing import Dict, List

import aiohttp
from aiogram import Bot, Dispatcher, F, Router
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    BufferedInputFile,
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("wqsw-bot")

BOT_TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
BACKEND_API_URL = os.environ.get("BACKEND_API_URL", "http://web-api:3000").rstrip("/")
API_ACCESS_KEY = os.environ.get("API_ACCESS_KEY", "")

router = Router()

user_mode: Dict[int, str] = {}
user_depth: Dict[int, str] = {}
user_history: Dict[int, List[Dict[str, str]]] = {}


def main_menu_kb(user_id: int) -> InlineKeyboardMarkup:
    depth = user_depth.get(user_id, "detailed")
    depth_label = {
        "detailed": "Подробный",
        "technical": "Технический",
        "creative": "Творческий",
        "concise": "Краткий",
    }.get(depth, "Подробный")

    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(text="Умный чат", callback_data="mode:chat"),
                InlineKeyboardButton(text="Создать фото", callback_data="mode:image"),
            ],
            [
                InlineKeyboardButton(text="Создать музыку", callback_data="mode:music"),
                InlineKeyboardButton(text="Создать видео", callback_data="mode:video"),
            ],
            [
                InlineKeyboardButton(
                    text=f"Стиль ответов: {depth_label}", callback_data="cycle_depth"
                ),
                InlineKeyboardButton(text="Очистить диалог", callback_data="clear_chat"),
            ],
            [
                InlineKeyboardButton(text="Помощь и команды", callback_data="help"),
            ],
        ]
    )


def api_headers() -> Dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if API_ACCESS_KEY:
        headers["Authorization"] = f"Bearer {API_ACCESS_KEY}"
    return headers


@router.message(CommandStart())
async def cmd_start(message: Message) -> None:
    uid = message.from_user.id
    user_mode[uid] = "chat"
    user_depth.setdefault(uid, "detailed")
    await message.answer(
        "Добро пожаловать в WQSW.\n\n"
        "Все ответы и генерация медиа работают локально на сервере. "
        "Выберите нужный режим в меню ниже или просто напишите сообщение.",
        reply_markup=main_menu_kb(uid),
    )


@router.message(Command("menu"))
async def cmd_menu(message: Message) -> None:
    await message.answer("Главное меню WQSW:", reply_markup=main_menu_kb(message.from_user.id))


@router.message(Command("clear"))
async def cmd_clear(message: Message) -> None:
    user_history[message.from_user.id] = []
    await message.answer("Контекст диалога очищен.", reply_markup=main_menu_kb(message.from_user.id))


@router.callback_query(F.data.startswith("mode:"))
async def on_mode_select(callback: CallbackQuery) -> None:
    uid = callback.from_user.id
    mode = callback.data.split(":", 1)[1]
    user_mode[uid] = mode
    prompts = {
        "chat": "Режим «Умный чат» активен. Напишите любой вопрос или задачу.",
        "image": "Режим «Создать фото» активен. Опишите сцену, стиль и освещение — фото сгенерируется локально на сервере.",
        "music": "Режим «Создать музыку» активен. Опишите жанр и настроение — пришлю готовый WAV-трек.",
        "video": "Режим «Создать видео» активен. Опишите сюжет — пришлю готовый MP4-ролик.",
    }
    await callback.message.answer(
        prompts.get(mode, "Режим обновлён."), reply_markup=main_menu_kb(uid)
    )
    await callback.answer()


@router.callback_query(F.data == "cycle_depth")
async def on_cycle_depth(callback: CallbackQuery) -> None:
    uid = callback.from_user.id
    order = ["detailed", "technical", "creative", "concise"]
    current = user_depth.get(uid, "detailed")
    user_depth[uid] = order[(order.index(current) + 1) % len(order)]
    await callback.message.edit_reply_markup(reply_markup=main_menu_kb(uid))
    await callback.answer("Стиль ответов переключён")


@router.callback_query(F.data == "clear_chat")
async def on_clear_chat(callback: CallbackQuery) -> None:
    user_history[callback.from_user.id] = []
    await callback.message.answer("История текущего диалога сброшена.", reply_markup=main_menu_kb(callback.from_user.id))
    await callback.answer("Очищено")


@router.callback_query(F.data == "help")
async def on_help(callback: CallbackQuery) -> None:
    await callback.message.answer(
        "Команды WQSW:\n"
        "/start — запуск и главное меню\n"
        "/menu — показать кнопки\n"
        "/clear — очистить память диалога\n\n"
        "Все обращения логируются в PostgreSQL и видны в веб-админке WQSW.",
        reply_markup=main_menu_kb(callback.from_user.id),
    )
    await callback.answer()


async def download_media_bytes(session: aiohttp.ClientSession, relative_url: str) -> bytes:
    full_url = relative_url if relative_url.startswith("http") else f"{BACKEND_API_URL}{relative_url}"
    async with session.get(full_url, headers=api_headers()) as r:
        r.raise_for_status()
        return await r.read()


@router.message(F.text)
async def handle_text(message: Message) -> None:
    uid = message.from_user.id
    username = message.from_user.username or message.from_user.full_name or f"tg_{uid}"
    mode = user_mode.get(uid, "chat")
    depth = user_depth.get(uid, "detailed")
    wait_msg = await message.answer("Обрабатываю запрос на локальном сервере WQSW...")

    endpoint_map = {
        "chat": "/api/v1/chat",
        "image": "/api/v1/media/image",
        "music": "/api/v1/media/music",
        "video": "/api/v1/media/video",
    }
    endpoint = endpoint_map.get(mode, "/api/v1/chat")
    history = user_history.get(uid, [])[-8:]

    payload = {
        "message": message.text,
        "prompt": message.text,
        "history": history if mode == "chat" else [],
        "depth": depth,
        "channel": "telegram",
        "userId": f"tg_{uid}",
        "username": f"@{username}" if not username.startswith("@") else username,
    }

    try:
        timeout = aiohttp.ClientTimeout(total=300)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(
                f"{BACKEND_API_URL}{endpoint}", json=payload, headers=api_headers()
            ) as resp:
                data = await resp.json()
                if resp.status >= 400:
                    await wait_msg.edit_text(f"Ошибка сервера: {data.get('error', resp.status)}")
                    return

            if mode == "chat":
                reply_text = data.get("reply", "Пустой ответ от модели.")
                user_history.setdefault(uid, []).extend(
                    [
                        {"role": "user", "text": message.text},
                        {"role": "assistant", "text": reply_text},
                    ]
                )
                user_history[uid] = user_history[uid][-12:]
                chunks = [reply_text[i : i + 3900] for i in range(0, len(reply_text), 3900)]
                await wait_msg.edit_text(chunks[0])
                for chunk in chunks[1:]:
                    await message.answer(chunk)
            elif mode == "image":
                res = data.get("result", {})
                if res.get("imageUrl"):
                    raw = await download_media_bytes(session, res["imageUrl"])
                    await wait_msg.delete()
                    await message.answer_photo(
                        BufferedInputFile(raw, filename="wqsw_photo.png"),
                        caption=res.get("title", "Готово"),
                        reply_markup=main_menu_kb(uid),
                    )
                else:
                    await wait_msg.edit_text(
                        f"Фото-сцена: {res.get('title', '')}\n\n{res.get('compositionSummaryRu', '')}"
                    )
            elif mode == "music":
                res = data.get("result", {})
                if res.get("audioUrl"):
                    raw = await download_media_bytes(session, res["audioUrl"])
                    await wait_msg.delete()
                    await message.answer_audio(
                        BufferedInputFile(raw, filename="wqsw_track.wav"),
                        title=res.get("title", "WQSW Track"),
                        reply_markup=main_menu_kb(uid),
                    )
                else:
                    await wait_msg.edit_text(
                        f"Трек: {res.get('title')}\n{res.get('genre')} · {res.get('bpm')} BPM"
                    )
            elif mode == "video":
                res = data.get("result", {})
                if res.get("videoUrl"):
                    raw = await download_media_bytes(session, res["videoUrl"])
                    await wait_msg.delete()
                    await message.answer_video(
                        BufferedInputFile(raw, filename="wqsw_video.mp4"),
                        caption=res.get("title", "Готово"),
                        reply_markup=main_menu_kb(uid),
                    )
                else:
                    await wait_msg.edit_text(f"Видео: {res.get('title', 'Готово')}")
    except Exception as exc:
        logger.exception("Failed handling Telegram message")
        await wait_msg.edit_text(f"Не удалось выполнить запрос: {exc}")


async def main() -> None:
    bot = Bot(token=BOT_TOKEN)
    dp = Dispatcher()
    dp.include_router(router)
    logger.info("Starting WQSW Telegram bot polling...")
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
