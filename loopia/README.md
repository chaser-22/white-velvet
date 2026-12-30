# Putting the site on Loopia

Loopia's web hosting cannot run Node.js, so the site is built as plain files plus
one PHP script for the booking form. The Vercel build (`npm run build`) is not
affected.

Needs a Loopia package with FTP and PHP (Privat has both).

## 1. Build

```bash
npm run build:loopia
```

The result is the `dist-loopia` folder.

## 2. Before touching the live site

- The new site replaces the Sitebuilder site on `white-velvet.se`. Save any texts
  and photos from the old one that you want to keep.
- Do not delete the Sitebuilder site until the new one works. Ask Loopia support
  whether switching back restores it.

## 3. Upload

First create an FTP account in Loopia Kundzon ("Lägg till/skapa…" → FTP-konto).

The quickest way needs nothing installed on Windows:

```bash
npm run upload:loopia
```

It asks for the FTP password, uploads `dist-loopia` over TLS with Windows' own
`curl`, and also uploads `loopia/booking-config.php` if it has a mail password
(see section 4). The user name is `whitevelvet`; set `LOOPIA_FTP_USER` to use
another one.

By hand instead:

1. Create the FTP account as above.
2. Connect with FileZilla to `ftpcluster.loopia.se`, using TLS.
3. Upload **the contents** of `dist-loopia` to `white-velvet.se/public_html`.
   Include the hidden file `.htaccess` and the folder `_next`.

## 4. Booking email

1. Copy `loopia/booking-config.example.php` and name the copy `booking-config.php`.
2. Fill in the mailbox password. Check the three addresses.
3. Upload it to `white-velvet.se/`, the folder **above** `public_html`.

Do not commit `booking-config.php` or send it to anyone.

## 5. Switch the domain

In Loopia Kundzon, for `white-velvet.se`:

1. Set the domain's configuration to **Hemsida hos Loopia** (instead of Sitebuilder).
2. Turn on the free Let's Encrypt certificate, then tick **Tvinga SSL**.

Leave `white-velvet.com` alone for now: its email runs on that domain.

## 6. Test

- Open the site, `/integritet` and `/cookies`, on a computer and a phone.
- Send a test booking with your own email address. Two emails should arrive: one
  to the business and one to you. Check the spam folder too.

If the form says the booking channel is not configured, `booking-config.php` is
missing, in the wrong folder, or has no password. If it says the request could not
be delivered, check the mailbox password; Loopia's error log has the reason.

## Updating the site later

Pushing to GitHub does **not** update Loopia. Run `npm run build:loopia` again and
upload the contents of `dist-loopia`, overwriting the old files.

The booking rules and email texts exist twice: `app/api/booking/route.node.ts`
(Vercel) and `loopia/public_html/api/booking.php` (Loopia). Change both. Services
and time slots come from `lib/content.ts` for both.
