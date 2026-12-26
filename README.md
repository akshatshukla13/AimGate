# AimGate

A practice app for GATE, India's entrance exam for master's degrees in engineering. It has 3,823 past computer science
questions rebuilt from PDFs, timed tests, and an AI tutor that drafts tests from a student's weak topics.

[![AimGate demo: solving a question, asking the tutor for a test, taking it and seeing the result](docs/demo.gif)](app/frontend/public/demo.mp4)

**[Open the app](https://aim-gate.vercel.app)** · **[Watch the full demo](app/frontend/public/demo.mp4)** (1 min 23 s, with sound)

- **PDFs to data:** a Python pipeline recovers the questions, formulas (as LaTeX), figures, tables and code.
- **AI tutor:** Gemini reads the student's results and picks from real past questions. A test is added only when the student publishes it.
- **Answers stay on the server** until a student checks one or hands in a test.
- **Built with** React, Node.js (Express), MongoDB, Gemini and Python.

Questions from official GATE papers, compiled by [GATE Overflow](https://gateoverflow.in).

The demo uses a sample student account, the wait for the AI is sped up, and the voice is computer-generated. To run it yourself, see [app/README.md](app/README.md).

## Question data

Turns the [GATE Overflow GATE CSE 2027 PDFs](https://github.com/GATEOverflow/GO-PDFs/releases/tag/gatecse-2027)
into JSON: questions, options, answers, figures, code, tables, tags and links.

| Subject | Questions | Output |
| --- | --- | --- |
| Algorithms | 358 | `data/algorithms/questions.json` |
| CO & Architecture | 251 | `data/co-architecture/questions.json` |
| Compiler Design | 242 | `data/compiler-design/questions.json` |
| Computer Networks | 226 | `data/computer-networks/questions.json` |
| Databases | 302 | `data/databases/questions.json` |
| Digital Logic | 313 | `data/digital-logic/questions.json` |
| Discrete Mathematics: Combinatory | 51 | `data/discrete-mathematics-combinatory/questions.json` |
| Discrete Mathematics: Graph Theory | 88 | `data/discrete-mathematics-graph-theory/questions.json` |
| Discrete Mathematics: Mathematical Logic | 78 | `data/discrete-mathematics-mathematical-logic/questions.json` |
| Discrete Mathematics: Set Theory & Algebra | 173 | `data/discrete-mathematics-set-theory-algebra/questions.json` |
| Engineering Mathematics: Calculus | 69 | `data/engineering-mathematics-calculus/questions.json` |
| Engineering Mathematics: Linear Algebra | 112 | `data/engineering-mathematics-linear-algebra/questions.json` |
| Engineering Mathematics: Probability | 125 | `data/engineering-mathematics-probability/questions.json` |
| General Aptitude: Analytical Aptitude | 48 | `data/general-aptitude-analytical-aptitude/questions.json` |
| General Aptitude: Quantitative Aptitude | 197 | `data/general-aptitude-quantitative-aptitude/questions.json` |
| General Aptitude: Spatial Aptitude | 19 | `data/general-aptitude-spatial-aptitude/questions.json` |
| General Aptitude: Verbal Aptitude | 165 | `data/general-aptitude-verbal-aptitude/questions.json` |
| Operating System | 343 | `data/operating-system/questions.json` |
| Programming and DS | 239 | `data/programming-and-ds-data-structures/questions.json` |
| Programming: Programming in C | 131 | `data/programming-programming-in-c/questions.json` |
| Theory of Computation | 293 | `data/theory-of-computation/questions.json` |
| **Total** | **3,823** | |

## Run

```
pip install -r requirements.txt
python tools/download.py
python tools/extract.py --subject "Compiler Design"
python tools/validate.py compiler-design
```

`--subject` is the chapter title exactly as in the PDF outline, without the number and count.
`--no-render` skips the question screenshots, for quicker trial runs.

## Browse the questions

Run the app in `app/` (see `app/README.md`).

## Adding a subject

1. `python tools/label_glyphs.py --subject "<title>"`. Formulas in the PDF are tiny pictures,
   one per symbol; `tools/glyphs.json` says what each one is. This lists the ones not known yet
   in `unknown_glyphs.png`.
2. Fill in `unknown_glyphs.json`, then `python tools/label_glyphs.py --merge`.
3. Run `extract.py` and `validate.py`, then read through the result: the validator checks
   structure, not whether every formula reads correctly.

`Programming and DS` joins two PDF chapters, "Programming and DS: Data Structures" and the one-question
"Programming and DS: Programming". After extracting either again, run `python tools/merge_programming.py`.

## Correcting a question

A few layouts (determinants beside text, tables used as options) cannot be read automatically.
`tools/corrections.json` holds their text, checked by eye against the PDF, under `<subject>:<id>`:
`set` replaces a field, `replace` swaps a piece of text, `options` supplies a missing list, and
`show_original` makes the app show the PDF picture as well. Extract the subject again afterwards;
add `--no-render` if the screenshots already exist.

## Fields

| Field | Meaning |
| --- | --- |
| `id`, `go_id` | number in the PDF; question number on gateoverflow.in |
| `exam` | name, year, set, question number |
| `type` | `mcq`, `msq`, `nat`, `true_false`, `fill_in_the_blank`, `descriptive`, `unspecified` |
| `marks` | 1 or 2 where the tags say so, else null |
| `question`, `options[].text` | Markdown; formulas in `$LaTeX$`, code in fences, figures as image links |
| `question_plain`, `options[].text_plain` | same without LaTeX, for search |
| `answer` | list of letters, number, `{min, max}`, true/false, or null when the PDF has none |
| `answer_raw` | the answer key's cell as printed (`N/A`, `TBA` and `X` included) |
| `images` | figures in the question; those belonging to an option are also in `options[].images` |
| `options_in_image` | the options exist only inside the figure |
| `question_image` | screenshot of the whole question as printed: use it if any text looks off |
| `show_original` | the text cannot fully show the printed layout; show the screenshot too |
| `corrected` | present when `corrections.json` changed the question |
| `url`, `answer_url` | question page; accepted answer |

Paths are relative to the subject's folder.

## Limits

- The PDF holds answer keys only. Worked solutions are on the website.
- Misprints in the PDF are kept as they are.
- `X` in the key is passed through unchanged; the PDF does not explain it.
- The PDFs' content belongs to GATE Overflow; check their terms before republishing it.
