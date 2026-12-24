# Deckpath

**[Open the web app](https://xorgol.github.io/deckpath/)**

Open an Anki deck or paste a Quizlet set and learn it as a path of short, Duolingo-style lessons. Everything runs in the browser: decks are never uploaded, and progress is saved on your device.

- Opens `.apkg` and `.colpkg` files, in both the current and the older Anki formats, with images and audio.
- Opens links to decks on sites that allow other pages to read their files, such as GitHub. AnkiWeb does not, so download the deck there and open the file.
- Takes cards as text: a set copied from Quizlet (⋯ menu, Export, Copy text), spreadsheet cells, or a `.txt`, `.csv` or `.tsv` file. It detects the separators and shows a preview. Pasting an edited set under the same name keeps your progress.
- Guesses which fields are the question and the answer, and lets you change them before starting.
- Picks exercises that suit each card: multiple choice, typing, word tiles, matching, fill-in-the-blank for cloze notes, and show-the-answer cards for long text or images.
- Renders formulas (MathJax and older LaTeX notation, including chemistry).
- Supports image occlusion, both Anki's own note type and the Image Occlusion Enhanced add-on.
- Schedules reviews at growing intervals, separately from Anki. It does not read or change your Anki progress.
- Decks and text files opened from a link can be shared as a course link that includes the name, colour and field choices.

## Limits

- Quizlet links cannot be opened, because Quizlet does not let other sites read its sets. Its export covers only sets you created, without pictures.
- Each note is studied in one direction; card templates and their styling are not reproduced.
- Formatting such as bold, colours and tables is reduced to plain text.
- Formulas are drawn with KaTeX. The few commands it does not support appear as source, as do full LaTeX documents.
- Progress stays in one browser and does not sync.

## Development

No build step and no server code:

```bash
python3 -m http.server -d docs
```

| Path | Contents |
|---|---|
| `docs/apkg.js` | Reads Anki files: zip, database, media, fields |
| `docs/cards.js` | Reads pasted text and CSV files |
| `docs/app.js` | Screens, course building, exercises, review schedule |
| `docs/vendor/` | [sql.js](https://github.com/sql-js/sql.js) 1.17.0 and [fzstd](https://github.com/101arrowz/fzstd) 0.1.1 and [KaTeX](https://github.com/KaTeX/KaTeX) 0.19.1, all MIT |
| `tests/` | `make_decks.py` generates test decks; `play.js` plays lessons by clicking; `node tests/cards.js` checks the text reader |

Decks are untrusted input: field HTML is reduced to text before display, and a content security policy blocks inline scripts.

Not affiliated with Anki, AnkiWeb, Quizlet or Duolingo.

## License

[MIT](LICENSE). The libraries in `docs/vendor/` keep their own MIT licences, included next to them. Decks you open remain under their authors' terms.
