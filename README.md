# Kharcha Kundli

Kharcha Kundli turns a PhonePe, Google Pay, Paytm or bank statement into year-in-review story cards, right in your browser: <https://kharchakundli.in>.

This repository is the exact code the site serves. It's public for one reason: so you can check that **your statement is never uploaded**. The file is read in the page's memory, and the page isn't allowed to send anything anywhere.

## Verify it yourself

1. **Airplane-mode test.** Open <https://kharchakundli.in> and give it a few seconds to finish loading. Turn on airplane mode (or switch off Wi-Fi), then add your statement. The cards still appear, because nothing needs the network.
2. **Check the `Content-Security-Policy` header.** Run `curl -sI https://kharchakundli.in | grep -i content-security-policy`, or look at the page's response headers in your browser's DevTools. It includes `connect-src 'none'`, which makes the browser block every fetch, XHR, WebSocket and beacon from the page, along with `default-src 'none'` and `form-action 'none'`. The same policy is in the `<meta>` tag at the top of `public/index.html`, and `public/_headers` sends it with every file, including the PDF worker.
3. **Read the code.** `public/app.js`, loaded by `public/index.html`, does all the input and output: reading the file, the PDF password prompt, drawing the cards and sharing them. `public/wrapped.js` turns statement rows into the numbers on the cards, with no DOM or network access. There's no build step, so what you read is what runs. `public/vendor/` holds the pdf.js library and the fonts.
4. **Run the tests.** With Node.js installed, run `node check.js`. Its test statements are synthetic; no real statement is included.

## What's here

- `public/`: the site, served as-is.
- `check.js`: tests for `public/wrapped.js`.

## License

All rights reserved. Published for transparency; not open source.

Third-party files keep their own licenses: pdf.js (Apache-2.0, `public/vendor/pdfjs-*/LICENSE`) and the Yatra One and Mukta fonts (SIL Open Font License, `public/vendor/fonts/OFL-*.txt`).
