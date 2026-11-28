# FTC Scout deployment guide

FTC Scout runs as a Node.js server that serves the website and its API. These steps work on your own computer or a Linux server.

## 1. Install requirements

Install [Node.js 24](https://nodejs.org/) and Git. Check that they are available:

```bash
node --version
npm --version
git --version
```

## 2. Get and build the app

Clone this repository, or open a terminal in your existing copy. From the project folder, run:

```bash
npm ci
npm run build
```

Keep development dependencies available during installation: the build needs them.

## 3. Start the server

```bash
npm start
```

Open **http://localhost:9005** on the server. To use it from another device on the same network, open `http://<server-ip>:9005` and allow that port through the server's firewall. Keep the terminal running; press `Ctrl+C` to stop the server.

The server listens on all network interfaces by default. You can change the address and port, for example:

```bash
HOST=127.0.0.1 PORT=8080 npm start
```

To check the server and database, visit `http://localhost:9005/api/pit-notes/health`. A working response includes `"ok":true`.

## 4. Keep data safe

Shared pit notes and match observations are saved in `data/pit-notes.sqlite`. The server creates the database when needed. The directory must be writable and must persist across restarts and deployments. On a hosting platform, attach persistent storage and set `FTC_SCOUT_DB_PATH` to a file on that storage, for example:

```bash
FTC_SCOUT_DB_PATH=/persistent/ftc-scout/pit-notes.sqlite npm start
```

Back up the database regularly. For a simple backup, stop the server cleanly, copy the SQLite database file to a safe location, and restart the server. Some app data and credentials are stored in each browser, so back those up using the app's export options too.

## 5. Deploy on a server or hosting platform

Use a Node.js host that supports a long-running server and persistent writable storage. Configure it with:

- **Node version:** 24
- **Install command:** `npm ci`
- **Build command:** `npm run build`
- **Start command:** `npm start`
- **Port:** the host can set `PORT`; otherwise the app uses `9005`.
- **Persistent database:** set `FTC_SCOUT_DB_PATH` to a file on the attached persistent storage.

For internet access, put the app behind an HTTPS reverse proxy or use a host that provides HTTPS. HTTPS is also needed for credential encryption outside `localhost`. The app's API has no built-in authentication; restrict access to trusted users or add authentication at the proxy before exposing it publicly. A static-only host cannot run the included API or SQLite database.

To update an existing deployment, back up the data, get the new code, run `npm ci` and `npm run build`, then restart the server. Keep the database on persistent storage during the update.

## Troubleshooting

- **“Build not found”**: run `npm run build` before `npm start`.
- **Port already in use**: stop the other process or choose a different `PORT`.
- **Database errors or missing notes after a restart**: check that the database directory is writable and on persistent storage.
- **API data does not load**: check `/api/proxy/health`, the server's internet access, and the vendor credentials and routing settings in the app.
