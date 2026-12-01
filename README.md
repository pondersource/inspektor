# RS Inspektor

[Ponder Source deployment](https://inspektor.pondersource.com) ·
[Upstream repository](https://gitea.kosmos.org/raucao/inspektor) ·
[AGPL-3.0 license](LICENSE)

Inspektor is a simple file browser for inspecting the contents of a
[remoteStorage](https://remotestorage.io) account. It is intended for RS app
developers and power users.

You're invited to contribute to this app and/or submit feedback to improve it. Please use the
[RS Discourse forums](https://community.remotestorage.io/t/rs-inspektor-a-simple-remotestorage-file-browser/428)
to post issues or ideas, and/or to request an account for gitea.kosmos.org
if you want to submit pull requests directly to the upstream repository. You
may also submit Git patches via [e-mail](mailto:raucao@kip.pe).

## Features

* [x] Connect RS accounts
* [x] Traverse/inspect directories
* [x] View document details
* [x] Render images in details
* [x] Render text content in details
* [x] Render JSON content tree view (optional source view)
* [x] Delete documents
* [x] Edit JSON content in tree view
* [x] Delete directories
* [ ] Edit content source
* [ ] Render other types of content (e.g. audio and video)
* [ ] Copy/move documents
* [ ] Copy/move directories (and enclosed files)
* [ ] Loading indicator for any view change that loads remote data
* [ ] Logo/icon
* [ ] Layout/support for small screens

## Prerequisites

You will need the following things properly installed on your computer.

* [Git](https://git-scm.com/)
* [Node.js 22](https://nodejs.org/) (with npm)
* [Google Chrome](https://google.com/chrome/)

## Installation

* `git clone <repository-url>` this repository
* `cd inspektor`
* `npm ci`

## Running / Development

* `npm start`
* Visit your app at [http://localhost:4200](http://localhost:4200).
* Visit your tests at [http://localhost:4200/tests](http://localhost:4200/tests).

### Code Generators

Make use of the many generators for code, try `ember help generate` for more details

### Running Tests

* `npm test`
* `npm test -- --server`

### Building

* `npm run build` (development)
* `npm run build-prod` (production)

### Atomic Drive bundle

`npm run build-atomic` packages the Ember interface and its Atomic Drive storage adapter as `atomic/inspektor-0.2.0.js`. The hosted build and the Drive bundle share the templates and styles. The Drive bundle uses the host's session and resource picker. It edits and deletes rows in the app's own table and opens other resources in Atomic for changes. Inline file previews require the host's `store.files.read` capability. The app displays file resource metadata when that capability is unavailable.

### Deploying

GitHub Actions tests and deploys the production build from `master` to GitHub Pages.

## Further Reading / Useful Links

* [ember.js](https://emberjs.com/)
* [ember-cli](https://ember-cli.com/)
* Development Browser Extensions
  * [ember inspector for chrome](https://chrome.google.com/webstore/detail/ember-inspector/bmdblncegkenkacieihfhpjfppoconhi)
  * [ember inspector for firefox](https://addons.mozilla.org/en-US/firefox/addon/ember-inspector/)


## PonderSource storage providers

Public OAuth application identifiers are configured in `app/config/storage-providers.js`. These are
client IDs/app keys, never client secrets. The shared PonderSource Dropbox
registration uses an app folder so these apps can share their remoteStorage data.
Google Drive can sync private data, but rs.js does not support public sharing URLs for that backend.

Register `https://inspektor.pondersource.com/connect` as the OAuth callback.
Nested routes return to this stable app route before starting provider sign-in.

The PonderSource Google OAuth project is `pondersource-apps`. It is in
production mode, available beyond named test users. Google verification is still
pending; users may see an unverified-app warning and the project has a lifetime
100-user cap until its requested scopes are approved. The published privacy
notice is https://pondersource.com/privacy.html.
The Dropbox app is **PonderSource Apps** (app key `gaezgoax9khjilj`), with
additional users enabled in development mode (up to 500 users).
