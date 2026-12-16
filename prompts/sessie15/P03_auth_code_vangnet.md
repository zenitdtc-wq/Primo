# P03 — Auth: code-invoer als vangnet + OTP 6–10 cijfers
Bug live: na klikken op de inloglink "Inloggen via deze link is niet gelukt" (PKCE: link geopend in andere browser, bv. Yahoo/Gmail-app). Supabase kan 6–10-cijferige OTP's sturen.
1. Zoek AuthCallbackPage en de login/signup-flow. Meld: flow (pkce/implicit), welke call (exchangeCodeForSession / verifyOtp), en de exacte Supabase-fout (error/error_description uit URL en exceptie) — log in de console, niet ruw tonen.
2. Code-invoer op hetzelfde scherm als het e-mailadres, direct na "verstuurd" (verifyOtp type 'email'; 'signup' voor nieuwe accounts).
3. Mislukte link → toon: "Deze link werkt niet in deze browser. Typ de code uit je mail hieronder, of open de link in de browser waar je hem aanvroeg." + code-veld + "Stuur een nieuwe code".
4. Code-veld: 6–10 cijfers (inputmode="numeric", autocomplete="one-time-code", geen maxLength 6), spaties weg bij plakken; tekst "code van 6 cijfers" → "de code uit je mail". Onder "Kijk in je mailbox": "Niets gekregen? Kijk ook in je spam."
5. Generieke fout "Er ging iets mis": toon bij een 500 van /otp "We konden je mail nu niet versturen. Probeer het over een minuut opnieuw." en log de echte fout.
6. Tests: unit (missing code verifier → code-invoer; 6- en 8-cijferige code volledig naar verifyOtp), Playwright met gemockte Supabase (code invullen → ingelogd). lint, i18n:check (nl-BE + en), build.
Commit "fix(auth): code-invoer als vangnet, OTP 6–10 cijfers, duidelijke foutmeldingen". Wacht op "push".
