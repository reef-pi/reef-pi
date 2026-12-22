# Controller identity in the signed-in UI (#3445)

Use the existing Settings name for the dashboard status strip, desktop brand subtitle and accessible link, mobile and tablet drawer, and tab title. Keep the reef-pi product mark and translated navigation labels. For blank, missing or loading names show reef-pi and omit duplicate brand text. Render names as text and truncate long labels visually.

The system summary currently holds the startup name. Have the daemon supply the persisted name when computing the existing info response, falling back to startup configuration on read failure. This avoids a second HTTP request and local storage drift. Publish successful saves to Redux immediately. Failed saves and unsaved input leave the current identity intact.

Sign-in branding, hardware and telemetry identifiers, user data and reef-specific documentation remain unchanged. Use a disposable database and synthetic browser data for verification.
