# Put Kiryana online (AWS)

One Ubuntu server runs everything in Docker. A small web server (Caddy) in front gets a free HTTPS certificate,
which browsers need before they allow the microphone. No other service can be reached from the internet.

## 1. Make the server (AWS console, EC2, Launch instance)

| Setting | Choose |
|---|---|
| Account | the **Free plan**; also set a budget alert in Billing |
| Image | Ubuntu Server 24.04 LTS, 64-bit (x86) |
| Type | 4 GB of memory, for example `c7i-flex.large`. 1 GB is too small |
| Key pair | create one and keep the `.pem` file private |
| Disk | 25 GB gp3 |
| Firewall | SSH (22) from **My IP** only; HTTP (80) and HTTPS (443) from anywhere |

## 2. Install (about 10 minutes)

In PowerShell, with your own file and the server's public IP:

    ssh -i C:\path\to\key.pem ubuntu@SERVER-IP

Then on the server:

    git clone -b kiryana https://github.com/ahsanaltafkhan/AWAAZ.git kiryana
    cd kiryana
    sudo bash deploy/server.sh

It asks for the Gemini key and two demo phone numbers (one shop owner, one customer). At the end it prints the
web address and the login code. The key and the code are kept only in `.env` on the server.

## 3. Prepare the demo shop

1. Log in as the shop owner with the demo number, choose a language and give the shop a name.
2. Add the common items and set some prices.
3. Add a customer with the customer's demo number, so the customer login has something to show.

Give visitors the address, a demo number and the code. **Everyone who has them shares this one shop**, so put no real
people's names or numbers in it. Other numbers cannot log in, because no real SMS is sent: their codes are only in the
server's log (`sudo docker compose logs api`).

## 4. Daily use

* **Turn it off** when nobody needs it: EC2, Instance state, **Stop** (not Terminate, which deletes it).
* After **Start**, wait about 3 minutes. The IP has changed, and so has the address: `https://` + the new IP with `-`
  in place of `.` + `.sslip.io`, for example `https://3-120-10-20.sslip.io`. An Elastic IP keeps it the same (small cost).
* Your own domain: point it to the server, then `sudo DOMAIN=shop.example.com bash deploy/server.sh`.
* New version: `git pull`, then `sudo bash deploy/server.sh`. Data and settings are kept.
* `AI_DAILY_LIMIT` in `.env` is the number of Gemini requests a day for all visitors (a spoken command needs about 3).
  After a change run `sudo bash deploy/server.sh` again.

## If the page does not open

* Check that ports 80 and 443 are open in the firewall: the certificate needs both.
* `sudo docker logs kiryana-caddy-1` shows certificate problems. `sslip.io` is a free shared service and can be at its
  certificate limit. Then use your own domain, or a free one such as DuckDNS, with `DOMAIN=...` as above.
