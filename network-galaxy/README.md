# Network Galaxy
A 3D, plain-language view of what your Mac is sending and receiving.

Start it:

    npm start

Then open http://localhost:4321

- Uses macOS's built-in `nettop`, `netstat` and `ps`. No admin password, no packet contents.
- Only reachable from this computer. Unknown addresses are looked up by name through your normal DNS service.
- Short-lived connections (under about 1.5 s) can be missed, and company names are best guesses.
