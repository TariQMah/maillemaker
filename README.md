# Maillemaker

![Maillemaker showing a lamb portrait woven in European 4-in-1, with the palette on the left and ring counts on the right](docs/preview.png)

Turn a picture into a European 4-in-1 chainmaille inlay you can weave. Free, and it runs in your browser.

**[Open Maillemaker](https://erynmontgomery.com/maillemaker/)**

## What it does

- Converts an image to rings, or lets you paint ring by ring, including cut-out gaps.
- Shows the sheet as metal rings in 3D, spaced the way your ring size can really link.
- Counts rings per color and estimates weight, cost, and finished size. Size is a range because it depends on how far the weave is stretched.
- Matches colors to rings sold by maille suppliers and builds a shopping list.
- Gives you a row-by-row checklist to weave from, plus a printable chart.

Your design autosaves in your browser. Use **Save** to download a backup. Prices and stock can be out of date, so check the shop before ordering.

## Run it locally

You need [Node.js](https://nodejs.org).

```sh
git clone https://github.com/unlikely-archivist/maillemaker.git
cd maillemaker
npm install
npm run dev
```

Then open http://localhost:5178.

The local app also has an **Auto-generate inlay** tool in the Image tab. It needs Python 3 and a few packages:

```sh
pip install -r tools/e41-inlay/requirements.txt
```

## Contributing

Bug reports, ideas, and pull requests are welcome, from maillers as well as programmers.

- New here? Try a [good first issue](https://github.com/unlikely-archivist/maillemaker/labels/good%20first%20issue).
- `src/core/` holds the weave geometry, ring counts, and image conversion. `src/app/` holds the interface.
- Before opening a pull request, run `npm test` and `npx tsc -p .`

## License

The code is licensed under [AGPL-3.0](LICENSE). You can use, change, and share it. If you distribute a modified version or run one for others, you must share its source under the same license.

The lamb example and the preview image above are adapted from [Dainty white lamb](https://commons.wikimedia.org/wiki/File:Dainty_white_lamb.jpg) by PiggiusMax and are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See the [list of changes](public/examples/lamb-credit.txt).
