# apksherlock

Personal site for **Stavro Xhardha** — Android engineering, blog reader, and contact. Static **HTML / CSS / vanilla JS**, designed for **[GitHub Pages](https://pages.github.com/)** on the [`apksherlock/apksherlock`](https://github.com/apksherlock/apksherlock) repository.

No build step and no server: open `index.html` in a browser.

- `js/script.js`: translations (EN/DE/SQ), theme, contact form
- `js/fx.js`: the water (WebGL2 wave simulation driven by mouse, touch and scroll), the hacker, reveals. The page works without it
- `js/art.js`: the city, the hacker and the portrait as embedded images, so WebGL can use them from disk
- `worker/`: Cloudflare Worker that relays the contact form

## License

See [LICENSE](LICENSE) (MIT).
