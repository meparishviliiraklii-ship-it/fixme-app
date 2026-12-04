// css/tailwind.css-ის თავიდან ასაწყობად (index.html-ში ახალი კლასის დამატების შემდეგ):
//   npx tailwindcss@3 -c tools/tailwind.config.js -i tools/tailwind.in.css -o css/tailwind.css --minify
module.exports = { content: ['./index.html'], theme: { extend: {} }, plugins: [] };
