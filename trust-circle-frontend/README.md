# Trust Circle frontend

This folder contains the Member, Admin and Super Admin web interface, built with HTML, CSS and vanilla JavaScript.

- `index.html` loads `js/config.js`, `js/mock-api.js`, `js/api.js`, then `js/app.js`.
- Production uses the Express API by default. Leave `window.TRUST_CIRCLE_API_URL` blank when served by the same Node origin.
- For a separately hosted API, set `window.TRUST_CIRCLE_API_URL` in `js/config.js` to the API base URL ending in `/api`.
- `?demo=1` explicitly selects the isolated mock-data demo. Do not use it for real accounts or payments.

The browser never receives the Supabase service-role key or Brevo credentials. Sensitive actions are authorized by the Express backend.
