# Кунжут · Дошка

Цифрова робоча дошка кафе «Кунжут» — Telegram Mini App.
Чотири розділи: **План роботи**, **Закупка**, **Стоп-лист**, **План продажів**.
Технічне завдання: [docs/TZ.txt](docs/TZ.txt).

## Як влаштовано

| Частина | Де | Файл |
|---|---|---|
| Інтерфейс | GitHub Pages | `index.html` |
| Сервер (перевірка Telegram + робота з базою) | Supabase Edge Function `board` | `supabase/functions/board/index.ts` |
| База даних | Supabase | `supabase/schema.sql` |

- Вхід — через Telegram: функція перевіряє підпис `initData` токеном бота.
- Новий працівник один раз вводить код доступу (секрет `ACCESS_CODE`) і потрапляє в таблицю `workers`.
- Прибрати працівника: Supabase → Table Editor → `workers` → видалити рядок.
- Синхронізація: кожні 5 секунд, поки дошка відкрита, і одразу після власних дій.
- Завдання ніколи не зникають самі — лише вручну.
- План продажів — один запис на день (за київським часом), історія зберігається.

## Налаштування (один раз)

1. **GitHub Pages:** Settings → Pages → Deploy from a branch → `main` / `(root)` → Save.
2. **База:** Supabase → SQL Editor → вставити `supabase/schema.sql` → Run.
3. **Функція:** Edge Functions → Deploy a new function → Via Editor → назва `board` → вставити код → Deploy.
   Потім у налаштуваннях функції вимкнути **Verify JWT** (перевірку робить сама функція через Telegram).
4. **Секрети:** Edge Functions → Secrets → `BOT_TOKEN` (від @BotFather) і `ACCESS_CODE` (код для працівників).
5. **Адреса:** у `index.html` вказати `SUPABASE_URL` (Project URL).
6. **Бот:** @BotFather → `/mybots` → бот → Bot Settings → Menu Button → URL сторінки GitHub Pages.

## Історія змін

- **v1** (5.12.2026) — перша версія: 4 розділи, вхід через Telegram, код доступу, синхронізація.
