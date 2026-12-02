# Fix Me — გამოქვეყნება (Vercel, უფასო)

ფაილები: `index.html` (აპლიკაცია) და `api/diagnose.js` (AI-ს სერვერული ნაწილი).

1. github.com-ზე შექმენი ახალი private repository და ატვირთე ორივე ფაილი იმავე სტრუქტურით (`index.html`, `api/diagnose.js`).
2. vercel.com → Sign up with GitHub → Add New → Project → აირჩიე ეს repository → Deploy.
3. Project → Settings → Environment Variables → დაამატე:
   - `GEMINI_API_KEY` = შენი გასაღები (...QCyQ)
   - (არასავალდებულო) `AI_MODEL` = მოდელის სახელი, თუ გამოცვლა გინდა
4. Deployments → ბოლო deploy-ზე Redeploy (რომ ცვლადები ამოქმედდეს).
5. გახსენი Vercel-ის ლინკი ტელეფონზე და ჩაატარე ტესტი.

ტელეფონზე: Chrome/Safari → ⋮ / გაზიარება → "Add to Home Screen".
