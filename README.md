# Fix Me — გამოქვეყნება (Vercel, უფასო)

## ფაილები
- `index.html` — აპლიკაცია; `css/tailwind.css` — სტილები (წინასწარ აწყობილი)
- `api/diagnose.js` — AI დიაგნოსტიკა (Gemini)
- `api/order.js` — შეკვეთის მიღება (ბაზა + Telegram)
- `api/public.js` — საჯარო მონაცემები: სტატუსი, რიგი, შეფასებები, შეკვეთის ტრეკერი
- `api/admin.js` — სპეციალისტის პანელი (პაროლით)
- `api/digest.js` — დღიური ანგარიში Telegram-ში (Cron, 23:00 თბილისის დროით; კვირაობით — კვირის ანგარიშიც)
- `api/_lib.js` — საერთო ფუნქციები (ცალკე endpoint არ არის)
- `supabase/schema.sql` — ბაზის ცხრილები

## 1. Supabase (ბაზა)
1. supabase.com → New project.
2. SQL Editor → New query → ჩასვი `supabase/schema.sql`-ის შიგთავსი → **Run**.
3. Project Settings → API: დააკოპირე **Project URL** და **service_role** გასაღები.

## 2. Vercel
1. vercel.com → Add New → Project → აირჩიე ეს repository → Deploy.
2. Project → Settings → Environment Variables:

| ცვლადი | აუცილებელია | რისთვის |
|---|---|---|
| `GEMINI_API_KEY` | კი | AI დიაგნოსტიკა |
| `AI_MODEL` | არა | სასურველი Gemini მოდელი |
| `SUPABASE_URL` | კი | ბაზა (Project URL) |
| `SUPABASE_SERVICE_KEY` | კი | ბაზა (service_role გასაღები — არასდროს ჩასვა index.html-ში) |
| `ADMIN_PASSWORD` | კი | სპეციალისტის პანელის პაროლი (გრძელი, უნიკალური) |
| `TELEGRAM_BOT_TOKEN` | რეკომენდებული | შეკვეთის შეტყობინება (BotFather) |
| `TELEGRAM_CHAT_ID` | რეკომენდებული | შენი chat ID (@userinfobot) |
| `CRON_SECRET` | დღიური ანგარიშისთვის | გრძელი შემთხვევითი ტექსტი |

3. Deployments → ბოლო deploy-ზე **Redeploy** (რომ ცვლადები ამოქმედდეს).

## გამოყენება
- სპეციალისტის პანელი: ლოგოზე 7-ჯერ სწრაფი დაჭერა → პაროლი.
- ახალი შეფასებები ჩანს **დადასტურების შემდეგ** (პანელი → ცოდნის ბაზა → შეფასებები).
  დასრულებული შეკვეთის კლიენტის შეფასება ავტომატურად ქვეყნდება.
- ტელეფონზე: Chrome/Safari → ⋮ / გაზიარება → "Add to Home Screen".

## სტილების თავიდან აწყობა
თუ `index.html`-ში დაამატებ Tailwind-ის ახალ კლასს, რომელიც ჯერ არსად გამოიყენება:
```
npx tailwindcss@3 -c tools/tailwind.config.js -i tools/tailwind.in.css -o css/tailwind.css --minify
```
