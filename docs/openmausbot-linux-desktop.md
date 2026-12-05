# OpenMausBot Linux desktop on Coolify

Use this runbook when an existing OpenMausBot service on a Linux VPS needs a private desktop. The setup described here used OpenMausBot 0.1.195, rootless Podman on the VPS, and Coolify's Traefik 3.8.0 proxy. OpenMausBot runs as an optional service alongside the Aperture stack. Start with [Getting started](getting-started.md) for Aperture itself.

## What broke and how to recognize it

| Symptom | Cause in this deployment | Fix |
| --- | --- | --- |
| **Install a supported container runtime** | The VPS had Podman, but the OpenMausBot container could neither run a Podman client nor reach the runtime socket. | Give OpenMausBot access to a dedicated rootless Podman runtime and make the desktop workspace mounts resolve on both sides. |
| The Mac prompts for a new pairing code after the cutover | Moving the app listener from `8799` to `18799` changed the session cookie name. The original cookie and session records were still present. | Keep the original `OMB_PORT` and data volume. Restoring `8799` made the Mac's existing session usable again. |
| Screen shows a preview, but Chrome's live viewer disconnects | The viewer API returned HTTP 200, then the WebSocket upgrade returned HTTP 403. Traefik sent `X-Forwarded-Proto: wss`. This OpenMausBot version recognizes `http` and `https` when checking the request origin. | Set `X-Forwarded-Proto: https` on the viewer API route that already terminates TLS. Keep the browser's original `Host` and `Origin` and keep the existing session checks. |

See the [Local VM runtime requirements](https://docs.openmausbot.com/docs/computers/local-vm), [OpenMausBot request origin source](https://github.com/milind-soni/OpenMausBot/blob/v0.1.195/server/request-auth.ts), and [Traefik forwarded-header source](https://github.com/traefik/traefik/blob/v3.8.0/pkg/middlewares/forwardedheaders/forwarded_header.go).

## Connect the runtime

1. Record the current public hostname, TLS route, `OMB_PORT`, and persistent data mount. Keep a paired administrator session available. Before a cutover, take a consistent filesystem backup while OpenMausBot is stopped. The complete data mount includes local credentials and pairing state, so restrict access to the backup. [OpenMausBot data and backups](https://docs.openmausbot.com/docs/self-hosting/data-and-backups)
2. Use a dedicated rootless Podman account. Provide the OpenMausBot service with a compatible Podman remote client and private access to that account's Unix socket. Enable the socket at boot. Test from **inside** the OpenMausBot service with `podman info`. The upstream recipe shows the client, socket, and UID mapping. [OpenMausBot Podman recipe](https://github.com/milind-soni/OpenMausBot/tree/main/deploy/podman)
3. Make the desktop workspace path the same for OpenMausBot and the Podman host. The Podman engine resolves bind mount sources on the host. The app must also be able to reach the desktop's loopback viewer ports. In the verified setup, OpenMausBot shared the VPS network namespace and listened on loopback. Traefik reached it through a private relay. Keep the Podman socket and the raw desktop viewer ports off the public network.
4. Reuse the current data volume, hostname, certificate route, and internal listening port when you switch over. Start the private desktop from **Settings → Desktops & browser → Private desktops**. Use **Screen** on a bot assigned to that desktop.

## Fix the live viewer upgrade

Use this only for the WebSocket origin failure above. In Coolify, add a [Traefik dynamic configuration](https://coolify.io/docs/core/networking/proxy/traefik/dynamic-config) for the authenticated viewer path. Replace the example hostname, HTTPS entry point, service, and certificate resolver with the names already in use. Set the priority higher than the existing general HTTPS route for that host.

```yaml
http:
  routers:
    openmausbot-viewer-https:
      entryPoints:
        - https
      rule: 'Host(`mausbot.example.com`) && PathPrefix(`/api/desktop-viewer/`)'
      priority: 310
      service: existing-openmausbot-service@file
      middlewares:
        - openmausbot-viewer-origin
      tls:
        certResolver: letsencrypt
  middlewares:
    openmausbot-viewer-origin:
      headers:
        customRequestHeaders:
          X-Forwarded-Proto: https
```

The HTTPS entry point determines the scheme in this example. Traefik continues to handle the WebSocket upgrade and forward the browser's origin. Coolify can load this file without restarting OpenMausBot or changing DNS. [Traefik WebSocket routing](https://doc.traefik.io/traefik/user-guides/websocket/)

## Verify and roll back

- Reload the workspace in the paired Mac app. Open the bot's **Screen** panel, then click **Open** to verify the live view. **Open** can take input control. Use **Hand control back** when the bot should resume input, or **Full screen** from the preview to watch.
- In a paired Chrome session, open the hosted viewer. For the shared desktop, the path is `/desktop-viewer#target=local%2Fshared`. Confirm **Desktop connected** and that the desktop renders.
- Confirm the public hostname and certificate still match the original setup, the service uses the original data volume, and viewer API requests without a session return HTTP 403.

To undo the viewer fix, remove only its dynamic configuration and check that the original HTTPS route still responds. If the runtime cutover has to be reversed, restore the saved OpenMausBot Compose and relay settings, then start the service on the original data volume and port. Use the filesystem backup for data recovery if needed.
