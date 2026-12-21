import asyncio
import html
import json
import logging
import os
import re
import time
from typing import Dict, List

import aiohttp
from aiogram import Bot, Dispatcher, F, Router
from aiogram.enums import ChatAction, ParseMode
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    BotCommand,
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
user_persona: Dict[int, str] = {}
user_history: Dict[int, List[Dict[str, str]]] = {}
user_stats: Dict[int, Dict[str, float]] = {}

DEPTH_LABELS = {
    "pro": "WQSW Pro",
    "fast": "WQSW Fast",
    "code": "WQSW Code",
    "creative": "WQSW Creative",
}
DEPTH_ORDER = ["pro", "fast", "code", "creative"]

PERSONA_LABELS = {
    "universal": "Универсальный",
    "developer": "Разработчик",
    "marketer": "Маркетолог",
    "translator": "Переводчик",
}
PERSONA_PREFIXES = {
    "universal": "",
    "developer": "[Роль: Senior-инженер и архитектор. Отвечай технически точно, с чистыми примерами кода.]\n\n",
    "marketer": "[Роль: продуктовый маркетолог. Давай конкретные гипотезы, сильные формулировки и структуру.]\n\n",
    "translator": "[Роль: редактор-переводчик RU↔EN. Переводи естественно и точно.]\n\n",
}


def md_to_tg_html(text: str) -> str:
    """Safely converts common Markdown into Telegram-compatible HTML."""
    code_blocks: List[str] = []

    def _stash_code_block(match: re.Match) -> str:
        lang = (match.group(1) or "").strip()
        code = html.escape(match.group(2).strip("\n"))
        idx = len(code_blocks)
        if lang:
            code_blocks.append(f'<pre><code class="language-{html.escape(lang)}">{code}</code></pre>')
        else:
            code_blocks.append(f"<pre><code>{code}</code></pre>")
        return f"@@CODEBLOCK_{idx}@@"

    processed = re.sub(r"```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```", _stash_code_block, text)
    escaped = html.escape(processed)

    # Inline code
    escaped = re.sub(r"`([^`\n]+)`", r"<code>\1</code>", escaped)
    # Headings -> bold lines
    escaped = re.sub(r"(?m)^#{1,4}\s+(.+)$", r"<b>\1</b>", escaped)
    # Bold & Italic
    escaped = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escaped)
    escaped = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"<i>\1</i>", escaped)

    for idx, block in enumerate(code_blocks):
        escaped = escaped.replace(f"@@CODEBLOCK_{idx}@@", block)
    return escaped


def main_menu_kb(user_id: int) -> InlineKeyboardMarkup:
    depth = user_depth.get(user_id, "pro")
    persona = user_persona.get(user_id, "universal")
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
                    text=f"Модель: {DEPTH_LABELS.get(depth, 'WQSW Pro')}",
                    callback_data="cycle_depth",
                ),
                InlineKeyboardButton(
                    text=f"Роль: {PERSONA_LABELS.get(persona, 'Универсальный')}",
                    callback_data="open_persona",
                ),
            ],
            [
                InlineKeyboardButton(text="Статистика", callback_data="stats"),
                InlineKeyboardButton(text="Очистить диалог", callback_data="clear_chat"),
            ],
        ]
    )


def persona_kb(user_id: int) -> InlineKeyboardMarkup:
    active = user_persona.get(user_id, "universal")
    rows = []
    keys = list(PERSONA_LABELS.keys())
    for i in range(0, len(keys), 2):
        row = []
        for k in keys[i : i + 2]:
            prefix = "✓ " if k == active else ""
            row.append(
                InlineKeyboardButton(
                    text=f"{prefix}{PERSONA_LABELS[k]}",
                    callback_data=f"persona:{k}",
                )
            )
        rows.append(row)
    rows.append([InlineKeyboardButton(text="Главное меню", callback_data="open_menu")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def followup_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(text="Короче", callback_data="followup:short"),
                InlineKeyboardButton(text="Примером", callback_data="followup:code"),
                InlineKeyboardButton(text="Меню", callback_data="open_menu"),
            ]
        ]
    )


def api_headers() -> Dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if API_ACCESS_KEY:
        headers["Authorization"] = f"Bearer {API_ACCESS_KEY}"
    return headers


def record_user_stat(uid: int, latency_ms: float) -> None:
    st = user_stats.setdefault(uid, {"count": 0.0, "total_ms": 0.0})
    st["count"] += 1.0
    st["total_ms"] += latency_ms


async def safe_edit(msg: Message, text: str, reply_markup: InlineKeyboardMarkup | None = None) -> None:
    try:
        await msg.edit_text(
            md_to_tg_html(text),
            parse_mode=ParseMode.HTML,
            reply_markup=reply_markup,
            disable_web_page_preview=True,
        )
    except TelegramBadRequest as exc:
        if "message is not modified" in str(exc).lower():
            return
        try:
            await msg.edit_text(text, reply_markup=reply_markup, disable_web_page_preview=True)
        except TelegramBadRequest:
            pass


@router.message(CommandStart())
async def cmd_start(message: Message) -> None:
    uid = message.from_user.id
    user_mode[uid] = "chat"
    user_depth.setdefault(uid, "pro")
    user_persona.setdefault(uid, "universal")
    await message.answer(
        "<b>Добро пожаловать в WQSW Bot</b>\n\n"
        "Потоковые ответы с живой печатью, подсветкой кода, ролями ассистента и локальной генерацией "
        "<b>фото</b>, <b>WAV-музыки</b> и <b>видео</b>.\n\n"
        "Выберите режим в меню ниже или просто напишите запрос.",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(uid),
    )


@router.message(Command("menu"))
async def cmd_menu(message: Message) -> None:
    await message.answer(
        "<b>Главное меню WQSW</b>",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(message.from_user.id),
    )


@router.message(Command("clear"))
async def cmd_clear(message: Message) -> None:
    user_history[message.from_user.id] = []
    await message.answer(
        "Память диалога очищена. Можем начать новую тему.",
        reply_markup=main_menu_kb(message.from_user.id),
    )


@router.message(Command("persona"))
async def cmd_persona(message: Message) -> None:
    await message.answer(
        "<b>Выберите роль ассистента:</b>",
        parse_mode=ParseMode.HTML,
        reply_markup=persona_kb(message.from_user.id),
    )


@router.message(Command("stats"))
async def cmd_stats(message: Message) -> None:
    uid = message.from_user.id
    st = user_stats.get(uid, {"count": 0.0, "total_ms": 0.0})
    count = int(st["count"])
    avg_sec = f"{(st['total_ms'] / count / 1000):.1f} с" if count > 0 else "—"
    await message.answer(
        f"<b>Статистика WQSW Bot</b>\n\n"
        f"• Режим: <b>{user_mode.get(uid, 'chat')}</b>\n"
        f"• Модель: <b>{DEPTH_LABELS.get(user_depth.get(uid, 'pro'), 'WQSW Pro')}</b>\n"
        f"• Роль: <b>{PERSONA_LABELS.get(user_persona.get(uid, 'universal'), 'Универсальный')}</b>\n"
        f"• Сообщений в памяти: <b>{len(user_history.get(uid, []))}</b>\n"
        f"• Запросов выполнено: <b>{count}</b>\n"
        f"• Средний отклик: <b>{avg_sec}</b>",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(uid),
    )


@router.message(Command("help"))
async def cmd_help(message: Message) -> None:
    await message.answer(
        "<b>Команды WQSW Bot</b>\n\n"
        "/start · /menu — главное меню\n"
        "/pro · /fast · /code · /creative — переключение модели\n"
        "/photo · /music · /video — генерация медиа (можно сразу с описанием)\n"
        "/persona — роль ассистента\n"
        "/stats — статистика · /clear — очистить диалог",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(message.from_user.id),
    )


@router.message(Command("pro", "fast", "code", "creative"))
async def cmd_switch_depth(message: Message) -> None:
    uid = message.from_user.id
    parts = (message.text or "").split(maxsplit=1)
    cmd = parts[0].lstrip("/").split("@")[0].lower()
    user_depth[uid] = cmd
    user_mode[uid] = "chat"
    if len(parts) > 1 and parts[1].strip():
        await process_user_prompt(message, parts[1].strip(), mode="chat", depth=cmd)
    else:
        await message.answer(
            f"Модель переключена на <b>{DEPTH_LABELS[cmd]}</b>.",
            parse_mode=ParseMode.HTML,
            reply_markup=main_menu_kb(uid),
        )


@router.message(Command("photo", "music", "video"))
async def cmd_switch_media(message: Message) -> None:
    uid = message.from_user.id
    parts = (message.text or "").split(maxsplit=1)
    cmd = parts[0].lstrip("/").split("@")[0].lower()
    mapped = "image" if cmd == "photo" else cmd
    user_mode[uid] = mapped
    if len(parts) > 1 and parts[1].strip():
        await process_user_prompt(message, parts[1].strip(), mode=mapped)
    else:
        labels = {"image": "Создать фото", "music": "Создать музыку", "video": "Создать видео"}
        await message.answer(
            f"Режим <b>{labels[mapped]}</b> активен. Напишите описание прямо следующим сообщением.",
            parse_mode=ParseMode.HTML,
            reply_markup=main_menu_kb(uid),
        )


@router.callback_query(F.data == "open_menu")
async def cb_open_menu(callback: CallbackQuery) -> None:
    await callback.message.answer(
        "<b>Главное меню WQSW</b>",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(callback.from_user.id),
    )
    await callback.answer()


@router.callback_query(F.data.startswith("mode:"))
async def cb_mode_select(callback: CallbackQuery) -> None:
    uid = callback.from_user.id
    mode = callback.data.split(":", 1)[1]
    user_mode[uid] = mode
    prompts = {
        "chat": "Режим <b>Умный чат</b> активен. Напишите любой вопрос.",
        "image": "Режим <b>Создать фото</b> активен. Опишите сцену, стиль и освещение.",
        "music": "Режим <b>Создать музыку</b> активен. Опишите жанр и настроение — пришлю WAV-трек.",
        "video": "Режим <b>Создать видео</b> активен. Опишите сюжет — пришлю MP4-ролик.",
    }
    await callback.message.answer(
        prompts.get(mode, "Режим обновлён."),
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(uid),
    )
    await callback.answer()


@router.callback_query(F.data == "cycle_depth")
async def cb_cycle_depth(callback: CallbackQuery) -> None:
    uid = callback.from_user.id
    current = user_depth.get(uid, "pro")
    if current not in DEPTH_ORDER:
        current = "pro"
    next_depth = DEPTH_ORDER[(DEPTH_ORDER.index(current) + 1) % len(DEPTH_ORDER)]
    user_depth[uid] = next_depth
    try:
        await callback.message.edit_reply_markup(reply_markup=main_menu_kb(uid))
    except TelegramBadRequest:
        pass
    await callback.answer(f"Модель: {DEPTH_LABELS[next_depth]}")


@router.callback_query(F.data == "open_persona")
async def cb_open_persona(callback: CallbackQuery) -> None:
    await callback.message.answer(
        "<b>Выберите роль ассистента:</b>",
        parse_mode=ParseMode.HTML,
        reply_markup=persona_kb(callback.from_user.id),
    )
    await callback.answer()


@router.callback_query(F.data.startswith("persona:"))
async def cb_set_persona(callback: CallbackQuery) -> None:
    uid = callback.from_user.id
    p = callback.data.split(":", 1)[1]
    if p in PERSONA_LABELS:
        user_persona[uid] = p
        try:
            await callback.message.edit_reply_markup(reply_markup=persona_kb(uid))
        except TelegramBadRequest:
            pass
        await callback.answer(f"Роль: {PERSONA_LABELS[p]}")
    else:
        await callback.answer()


@router.callback_query(F.data == "clear_chat")
async def cb_clear_chat(callback: CallbackQuery) -> None:
    user_history[callback.from_user.id] = []
    await callback.message.answer(
        "Память диалога сброшена.", reply_markup=main_menu_kb(callback.from_user.id)
    )
    await callback.answer("Очищено")


@router.callback_query(F.data == "stats")
async def cb_stats(callback: CallbackQuery) -> None:
    uid = callback.from_user.id
    st = user_stats.get(uid, {"count": 0.0, "total_ms": 0.0})
    count = int(st["count"])
    avg_sec = f"{(st['total_ms'] / count / 1000):.1f} с" if count > 0 else "—"
    await callback.message.answer(
        f"<b>Статистика сессии</b>\n"
        f"• Модель: {DEPTH_LABELS.get(user_depth.get(uid, 'pro'), 'WQSW Pro')}\n"
        f"• В памяти: {len(user_history.get(uid, []))} сообщений\n"
        f"• Выполнено запросов: {count} (среднее {avg_sec})",
        parse_mode=ParseMode.HTML,
    )
    await callback.answer()


@router.callback_query(F.data.startswith("followup:"))
async def cb_followup(callback: CallbackQuery) -> None:
    kind = callback.data.split(":", 1)[1]
    await callback.answer("Готовлю уточнение...")
    if kind == "short":
        await process_user_prompt(
            callback.message,
            "Сократи предыдущий ответ до 4 самых главных тезисов.",
            mode="chat",
            depth="fast",
            explicit_user=callback.from_user,
        )
    elif kind == "code":
        await process_user_prompt(
            callback.message,
            "Покажи чистый практический пример кода к предыдущему ответу.",
            mode="chat",
            depth="code",
            explicit_user=callback.from_user,
        )


async def download_media_bytes(session: aiohttp.ClientSession, relative_url: str) -> bytes:
    full_url = relative_url if relative_url.startswith("http") else f"{BACKEND_API_URL}{relative_url}"
    async with session.get(full_url, headers=api_headers()) as r:
        r.raise_for_status()
        return await r.read()


async def process_user_prompt(
    message: Message,
    prompt_text: str,
    mode: str | None = None,
    depth: str | None = None,
    explicit_user=None,
) -> None:
    actor = explicit_user or message.from_user
    uid = actor.id
    username = actor.username or actor.full_name or f"tg_{uid}"
    active_mode = mode or user_mode.get(uid, "chat")
    active_depth = depth or user_depth.get(uid, "pro")
    persona_prefix = PERSONA_PREFIXES.get(user_persona.get(uid, "universal"), "")

    action_map = {
        "chat": ChatAction.TYPING,
        "image": ChatAction.UPLOAD_PHOTO,
        "music": ChatAction.UPLOAD_VOICE,
        "video": ChatAction.UPLOAD_VIDEO,
    }
    try:
        await message.bot.send_chat_action(message.chat.id, action_map.get(active_mode, ChatAction.TYPING))
    except Exception:
        pass

    wait_label = {
        "chat": "WQSW думает...",
        "image": "Создаю изображение на сервере WQSW...",
        "music": "Сочиняю WAV-трек на сервере WQSW...",
        "video": "Генерирую видео-сцену на сервере WQSW...",
    }.get(active_mode, "Обрабатываю запрос...")
    wait_msg = await message.answer(wait_label)

    started = time.monotonic()
    history = user_history.get(uid, [])[-8:]
    base_payload = {
        "message": f"{persona_prefix}{prompt_text}" if active_mode == "chat" else prompt_text,
        "prompt": prompt_text,
        "history": history if active_mode == "chat" else [],
        "depth": active_depth,
        "channel": "telegram",
        "userId": f"tg_{uid}",
        "username": f"@{username}" if not username.startswith("@") else username,
    }

    try:
        timeout = aiohttp.ClientTimeout(total=300)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            if active_mode == "chat":
                full_reply = ""
                last_edit_ts = 0.0
                async with session.post(
                    f"{BACKEND_API_URL}/api/v1/chat/stream",
                    json=base_payload,
                    headers=api_headers(),
                ) as resp:
                    if resp.status >= 400:
                        err_body = await resp.text()
                        await safe_edit(wait_msg, f"Ошибка сервера ({resp.status}): {err_body[:240]}")
                        return

                    buffer = ""
                    async for raw_chunk in resp.content.iter_any():
                        buffer += raw_chunk.decode("utf-8", errors="ignore")
                        while "\n\n" in buffer:
                            event, buffer = buffer.split("\n\n", 1)
                            for line in event.splitlines():
                                if not line.startswith("data: "):
                                    continue
                                try:
                                    payload = json.loads(line[6:])
                                except json.JSONDecodeError:
                                    continue
                                if payload.get("error"):
                                    await safe_edit(wait_msg, f"Ошибка: {payload['error']}")
                                    return
                                delta = payload.get("delta")
                                if delta:
                                    full_reply += delta
                                    now = time.monotonic()
                                    if now - last_edit_ts >= 0.85 and len(full_reply) <= 3800:
                                        last_edit_ts = now
                                        await safe_edit(wait_msg, f"{full_reply} ▍")

                elapsed_ms = (time.monotonic() - started) * 1000.0
                record_user_stat(uid, elapsed_ms)

                if not full_reply.strip():
                    await safe_edit(wait_msg, "Пустой ответ от модели.")
                    return

                user_history.setdefault(uid, []).extend(
                    [
                        {"role": "user", "text": prompt_text},
                        {"role": "assistant", "text": full_reply},
                    ]
                )
                user_history[uid] = user_history[uid][-12:]

                chunks = [full_reply[i : i + 3800] for i in range(0, len(full_reply), 3800)]
                await safe_edit(
                    wait_msg,
                    chunks[0],
                    reply_markup=followup_kb() if len(chunks) == 1 else None,
                )
                for idx, chunk in enumerate(chunks[1:]):
                    is_last = idx == len(chunks) - 2
                    try:
                        await message.answer(
                            md_to_tg_html(chunk),
                            parse_mode=ParseMode.HTML,
                            reply_markup=followup_kb() if is_last else None,
                        )
                    except TelegramBadRequest:
                        await message.answer(
                            chunk, reply_markup=followup_kb() if is_last else None
                        )
                return

            endpoint_map = {
                "image": "/api/v1/media/image",
                "music": "/api/v1/media/music",
                "video": "/api/v1/media/video",
            }
            async with session.post(
                f"{BACKEND_API_URL}{endpoint_map[active_mode]}",
                json=base_payload,
                headers=api_headers(),
            ) as resp:
                data = await resp.json()
                if resp.status >= 400:
                    await safe_edit(wait_msg, f"Ошибка сервера: {data.get('error', resp.status)}")
                    return

            elapsed_ms = (time.monotonic() - started) * 1000.0
            record_user_stat(uid, elapsed_ms)
            res = data.get("result", {})

            if active_mode == "image":
                if res.get("imageUrl"):
                    raw = await download_media_bytes(session, res["imageUrl"])
                    await wait_msg.delete()
                    await message.answer_photo(
                        BufferedInputFile(raw, filename="wqsw_photo.png"),
                        caption=f"<b>{html.escape(res.get('title', 'Готово'))}</b>",
                        parse_mode=ParseMode.HTML,
                        reply_markup=main_menu_kb(uid),
                    )
                else:
                    await safe_edit(
                        wait_msg,
                        f"**{res.get('title', 'Фото-сцена')}**\n\n{res.get('compositionSummaryRu', '')}",
                        reply_markup=main_menu_kb(uid),
                    )
            elif active_mode == "music":
                if res.get("audioUrl"):
                    raw = await download_media_bytes(session, res["audioUrl"])
                    await wait_msg.delete()
                    await message.answer_audio(
                        BufferedInputFile(raw, filename="wqsw_track.wav"),
                        title=res.get("title", "WQSW Track"),
                        reply_markup=main_menu_kb(uid),
                    )
                else:
                    chords = " → ".join(res.get("chords") or [])
                    await safe_edit(
                        wait_msg,
                        f"**{res.get('title', 'WQSW Track')}**\n{res.get('genre', '')} · {res.get('bpm', '')} BPM\n{chords}",
                        reply_markup=main_menu_kb(uid),
                    )
            elif active_mode == "video":
                if res.get("videoUrl"):
                    raw = await download_media_bytes(session, res["videoUrl"])
                    await wait_msg.delete()
                    await message.answer_video(
                        BufferedInputFile(raw, filename="wqsw_video.mp4"),
                        caption=f"<b>{html.escape(res.get('title', 'Готово'))}</b>",
                        parse_mode=ParseMode.HTML,
                        reply_markup=main_menu_kb(uid),
                    )
                else:
                    scenes = "\n".join(
                        f"• {s.get('timeRange', '')}: {s.get('visualRu', '')}"
                        for s in (res.get("scenes") or [])
                    )
                    await safe_edit(
                        wait_msg,
                        f"**{res.get('title', 'Видео-сцена')}**\n{res.get('cameraMovementRu', '')}\n\n{scenes}",
                        reply_markup=main_menu_kb(uid),
                    )
    except Exception as exc:
        logger.exception("Failed handling Telegram message")
        await safe_edit(wait_msg, f"Не удалось выполнить запрос: {exc}")


@router.message(F.text)
async def handle_text(message: Message) -> None:
    if not message.text or message.text.startswith("/"):
        return
    await process_user_prompt(message, message.text.strip())


async def register_commands(bot: Bot) -> None:
    await bot.set_my_commands(
        [
            BotCommand(command="start", description="Запуск и главное меню WQSW"),
            BotCommand(command="menu", description="Показать кнопки режимов"),
            BotCommand(command="pro", description="Модель WQSW Pro"),
            BotCommand(command="fast", description="Модель WQSW Fast"),
            BotCommand(command="code", description="Режим кода WQSW Code"),
            BotCommand(command="creative", description="Творческий режим"),
            BotCommand(command="photo", description="Создать фото"),
            BotCommand(command="music", description="Создать WAV-музыку"),
            BotCommand(command="video", description="Создать видео"),
            BotCommand(command="persona", description="Выбрать роль ассистента"),
            BotCommand(command="stats", description="Статистика сессии"),
            BotCommand(command="clear", description="Очистить память диалога"),
            BotCommand(command="help", description="Справка и команды"),
        ]
    )


async def main() -> None:
    bot = Bot(token=BOT_TOKEN)
    dp = Dispatcher()
    dp.include_router(router)
    await register_commands(bot)
    logger.info("Starting WQSW Telegram bot polling with live streaming...")
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
