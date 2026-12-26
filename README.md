<h1><img src="public/icon-192.png" alt="" width="44" align="top"> Cotejo for Android</h1>

<p align="center"><img src="docs/leitor.jpg" alt="The reader: a page with highlights and the citations underlined, and beside it one of them, with its note and the buttons to confirm it, correct it or say that it is not a citation"></p>

A reader of PDF and EPUB for Android tablets and phones, companion of [Cotejo](https://github.com/gsteiners/cotejo), a workbench for reading and citation analysis made for research in history. The computer finds the citations; the tablet shows the book with them, without internet. The interface is in **English** or **Brazilian Portuguese**.

- **Citations:** marked in the text, each beside its note. You confirm or correct one, change its passage, say that it is not a citation or make a new one, and Cotejo receives that.
- **Highlights:** with a finger or a pen, with colours and comments. They go to your Zotero account and come from it, in Zotero's own format.
- **Codes:** the themes you give to the highlights, in a tree, with colours and memos. They are the same as in Cotejo and in the Zotero plugin [QDA Codes](https://github.com/gsteiners/zotero-qda-codes).
- **Search:** in the whole text of the book, and in the lists of its highlights and citations, with filters.
- **Translation:** of a chosen passage, done on the device, between Portuguese, English, Spanish, French, German and Italian.
- **Reading:** white, sepia or night paper, and two taps to make a column of a PDF as wide as the screen.

The book in the picture is invented.

**Language:** the reader opens in Portuguese if the browser is in Portuguese, and in English otherwise. To change it, tap the gear in the library: *Settings* → *Language*. The commands of this project on the computer answer in Portuguese.

## Before you use it

This is a personal project, made for one piece of research and published as it is. **It is of little use without Cotejo**, which makes the package that each book needs. A PDF without its package opens, but with no citations and no highlighting; an EPUB does not open.

The citations are extracted by rules and **contain errors**: check them before you cite. The machine translation is good for understanding a passage, not for quoting it.

It has only been used on one tablet and one phone, in Chrome and Brave, and the newest features were tried mostly by automated tests on a computer. The part that runs on the computer has only been tested on Windows.

## Install and open

On the device, open **https://gsteiners.github.io/cotejo-android/** in Chrome or Brave and tap *Install on the device*, or *Install* in the menu of the browser. Install it before you add books: otherwise, Android may delete them, and your highlights, if it runs out of space. After the first time it opens without internet.

Then take the books to it, in one of two ways. Both need, on the computer, Cotejo working, [bun](https://bun.sh/) and this project in a folder beside the one of Cotejo:

```
somewhere\cotejo
somewhere\cotejo-android
```

### Through Koofr

[Koofr](https://koofr.eu/) is a cloud storage service. The books go through your own account.

1. In Koofr, make an [app password](https://app.koofr.net/app/admin/preferences/password) for the computer and another for each device. Do not use the password of your account.
2. On the computer, in the folder of this project, run this once. It asks for your e-mail and the app password, keeps them in the Credential Manager of Windows and checks the account with an invented file of 20 MB:

   ```powershell
   bun run koofr 20
   ```

3. In Cotejo, choose the works and send them to the tablet.
4. On the device, tap the gear in the library and, in *Settings*, sign in to Koofr. The books then appear in the library, in *Books on Koofr*: download them there.

What you say of the citations goes back the same way: in Cotejo, click *Synchronise with the tablet*.

### By cable

In the folder of this project, list the works of Cotejo and pack the one you want by its number:

```powershell
bun run pack
```

```powershell
bun run pack 4
```

The book and its package (`.stacks`) go to the folder `livros`. Copy both to the device and add them in the library of the reader. To take your corrections back without Koofr, make a safety copy in the library (*Make a copy*) and open that file in Cotejo.

## Zotero

To send highlights to Zotero and bring those made there, make a key at [zotero.org/settings/keys/new](https://www.zotero.org/settings/keys/new) that can read and write your library and read its notes, and type it in the part *Zotero* of the *Settings*, or of the panel of an open book. It is synchronised by itself, and with *Synchronise now*, in the library. Nothing you do on the device is sent until you turn that on.

- The book must be in your Zotero library, and synchronised with zotero.org. The highlights of a book that is not there stay on the device.
- If the same highlight changed on both sides, the reader asks which one to keep, in the library and in the panel *Zotero* of the book.
- **Renaming, joining or deleting a code changes the whole library**, also in books that are not on the device. Joining and deleting cannot be undone after they reach Zotero.

## Your data

- **There is no server of this project.** The page is only the program. Your books, highlights and notes stay on the device, and the reader sends nothing to its author.
- **It talks to two services, and only if you connect them.** Zotero gets your highlights and codes. Koofr has the books and packages that the computer sent, and gets from the device the list of books it has and what you said of the citations.
- **The Zotero key and the Koofr password** are kept on the device. To take one back, delete it in your account of that service.
- **Translation** downloads the translator and the languages the first time, after asking: 5 MB, and some 24 MB for each direction, or two directions between languages that are not English. After that it works without internet, and the passage does not leave the device. *Open in another app* is the exception: it gives the passage to the app you choose. The languages can be deleted in *Settings*.
- **Safety copy:** what has not gone to Zotero or Cotejo yet exists only on the device. *Make a copy*, in the library, keeps it in a file, without the books.

The books you read are probably copyrighted, and their packages have the text of the book and your notes: do not publish them.

## Origin and credits

- Part of the code came from [Cotejo](https://github.com/gsteiners/cotejo), which began as [qqap/stacks-referee](https://github.com/qqap/stacks-referee), under the MIT licence.
- PDFs are shown by [PDF.js](https://mozilla.github.io/pdf.js/), and passages are translated by the translator of Firefox ([Bergamot](https://browser.mt/)), with the models of Mozilla.
- The author decided what the program should do, and used it in their own research. The code was written with [Claude Code](https://claude.com/claude-code), Anthropic's AI tool.

## Licence

[MIT](LICENSE). The licences of what the page carries inside are in [public/licencas.txt](public/licencas.txt); the translator and its languages, by Mozilla, are under the MPL-2.0. The scripts in `pack` run with the code of Cotejo, which is under the AGPL-3.0.

## Development

```powershell
bun install
bun run build                    # type check, the texts in both languages, and the whole program in dist
bun run lang                     # only the texts: what has no English yet
bun run test                     # opens dist in Edge, without a window: build first
bun run test:pack                # only the tests of what makes the packages; needs Cotejo
```

There is no development server: after a change, build again. The texts of the interface are written in Portuguese in the code, and `src/lang/en.ts` has them in English. The tests use invented books and services of their own, never your accounts. A push to `main` publishes the page in GitHub Pages.
