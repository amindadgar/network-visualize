# Network Galaxy

A 3D, plain-language view of what your computer is sending and receiving, built with [three.js](https://threejs.org/).

Your computer, your router and the places you talk to appear in space, with little envelopes (network "packets") flying between them.

## Requirements

- macOS, Linux or Windows
- [Node.js](https://nodejs.org/) 18 or newer, with npm
- On Linux: the `ss` and `ip` commands (the `iproute2` package, usually already installed)

## Run it

```bash
cd network-galaxy
npm install
npm start
```

Then open the link printed in the terminal (it looks like `http://localhost:4321/#key=…`). Press `Ctrl+C` in the terminal to stop it.

To use another port: `PORT=5000 npm start` (in Windows PowerShell: `$env:PORT=5000; npm start`)

To run the tests: `npm test`

## What each system can show

| | macOS | Linux | Windows |
|---|---|---|---|
| Total speed in and out | Yes | Yes | Yes |
| Which apps talk to whom | Yes | Your own apps; all with `sudo` | Yes (TCP only) |
| Size per connection | Yes | TCP only | TCP only, as Administrator |
| Reply time | Yes | TCP only | No |

On Windows, open the terminal with **Run as administrator** to get sizes and flying envelopes for each connection. This switches on Windows' own per-connection counters.

Automatic tests on GitHub check that connections are read on Linux, Windows and macOS. The page itself has so far only been looked at on macOS.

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

## Manage connections

Press **⚙️ Manage** to see every open connection, grouped by app.

| Action | macOS | Linux | Windows |
|---|---|---|---|
| Quit an app (closes all its connections) | Yes | Yes | Yes |
| Cut one connection | No | With `sudo`, TCP only | As Administrator, IPv4 TCP only |

- You are asked to confirm first. Apps may reconnect on their own after a cut.
- Operating system programs, and the terminal running Network Galaxy, are left alone.
- Changes only work from the link printed in your terminal. It contains a new secret key each time you start, so do not share it. Opened without it, the page is view only.

## Privacy

- It reads connection counters and addresses using tools built into your system (`nettop` on macOS, `ss` on Linux, PowerShell on Windows). It never reads what is inside your traffic. No admin rights are required.
- The page is only reachable from your own computer.
- To name addresses, it does a reverse lookup through your normal DNS service.

## Limitations

- Very short connections (under about 1.5 seconds) can be missed.
- Company names are best guesses based on the address.
- It cannot run on GitHub Pages, because the live data comes from a program on your computer.

## Project layout

```
network-galaxy/
  server.js         serves the page and streams the data
  control.js        quit an app or cut a connection, with safety checks
  collectors/       reads connections (macos.js, linux.js, windows.js + windows.ps1)
  test/             checks for the collectors
  public/
    index.html      page layout
    app.js          3D scene
    style.css       styling
```
