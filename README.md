# Network Galaxy

A 3D, plain-language view of what your Mac is sending and receiving, built with [three.js](https://threejs.org/).

Your computer, your router and the places you talk to appear in space, with little envelopes (network "packets") flying between them.

## Requirements

- macOS
- [Node.js](https://nodejs.org/) with npm

## Run it

```bash
cd network-galaxy
npm install
npm start
```

Then open http://localhost:4321. Press `Ctrl+C` in the terminal to stop it.

To use another port: `PORT=5000 npm start`

## What you see

| On screen | Meaning |
|---|---|
| Blue envelopes | Data coming to you |
| Orange envelopes | Data leaving you |
| Planets | Companies or computers you are talking to. Bigger means more data |
| Tunnel | Your VPN, shown only when one is on |
| "Hidden site #…" | A stand-in address from a VPN app, so the real name is not visible |

- Click a planet to see which apps talk to it and how much was sent and received.
- Click an app in the list to show only its traffic.
- Drag to spin, scroll to zoom. You can also freeze or slow down the view.

## Privacy

- It reads connection counters and addresses using macOS's `nettop`, `netstat` and `ps`. It never reads what is inside your traffic, and needs no admin password.
- The page is only reachable from your own computer.
- To name addresses, it does a reverse lookup through your normal DNS service.

## Limitations

- Very short connections (under about 1.5 seconds) can be missed.
- Company names are best guesses based on the address.
- It cannot run on GitHub Pages, because the live data comes from a program on your Mac.

## Project layout

```
network-galaxy/
  server.js         collects the data and serves the page
  public/
    index.html      page layout
    app.js          3D scene
    style.css       styling
```
