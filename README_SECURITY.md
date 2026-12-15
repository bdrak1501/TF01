# TeleFix — Etap 1: utwardzenie istniejącego backendu

## Architektura pozostaje bez zmian

- Frontend: OVH (`https://telefixgliwice.pl` i `https://www.telefixgliwice.pl`).
- Backend: Render (`https://telefix.onrender.com`), repozytorium GitHub `bdrak1501/TF01`.
- Baza: dotychczasowe MongoDB Atlas.
- Stripe webhook: `https://telefix.onrender.com/webhook`.

## Co poprawiono

- Zamiast zwracać hasło administratora jako token, `/login` wydaje podpisany token HMAC-SHA256 ważny 8 godzin.
- `/orders` i `/status` wymagają `Authorization: Bearer <token>`.
- Dodano limit prób logowania, ogólny limit API i osobny limit tworzenia zamówień.
- CORS zezwala na dokładne domeny z `FRONTEND_ORIGINS`.
- Dodano nagłówki bezpieczeństwa, limit JSON i walidację danych.
- Dane osobowe są zapisywane z AES-256-GCM; stare rekordy AES-256-CTR pozostają możliwe do odczytu przez dotychczasowy klucz.
- Ceny zamówień sklepowych są liczone po stronie serwera z `catalog.json`; pola `price` i `total` przesyłane z przeglądarki nie są źródłem ceny.
- Stripe zapisuje zamówienie przed przekierowaniem do płatności, a webhook aktualizuje istniejący rekord zamiast tworzyć kolejny.
- Usunięto wyłączanie weryfikacji certyfikatów SMTP.
- Dodano `/health` do sprawdzania dostępności API.

## Zmienne środowiskowe Render

Wymagane:
- `MONGODB_URI`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `ADMIN_LOGIN`
- `ADMIN_PASSWORD` (minimum 12 znaków)
- `ADMIN_SESSION_SECRET` (minimum 32 bajty losowego sekretu)
- `ENCRYPT_KEY` (64 znaki HEX)

Zalecane:
- `FRONTEND_ORIGINS=https://telefixgliwice.pl,https://www.telefixgliwice.pl`

Opcjonalne:
- `LEGACY_ENCRYPT_KEY` — wyłącznie jeżeli poprzedni klucz szyfrowania różni się od nowego.
- `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`.

Wygeneruj `ADMIN_SESSION_SECRET` i `ENCRYPT_KEY` lokalnie, uruchamiając dwa razy:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Nie wklejaj tych wartości do repozytorium. Ustaw je w Render → Environment.

## Migracja danych

1. Zrób kopię MongoDB Atlas.
2. Sprawdź aktualną wartość `ENCRYPT_KEY` w Renderze.
3. Jeżeli poprzedni `ENCRYPT_KEY` był prawidłowym, losowym kluczem HEX, zachowaj jego dokładną wartość jako `ENCRYPT_KEY` w nowej wersji.
4. Jeżeli poprzednia aplikacja używała klucza złożonego z 64 zer (bo zmienna nie była ustawiona albo była ustawiona na same zera), ustaw nowy losowy `ENCRYPT_KEY` i `LEGACY_ENCRYPT_KEY` równe 64 znakom `0`.
5. Jeżeli poprzedni klucz był inny niż nowy, ustaw poprzedni jako `LEGACY_ENCRYPT_KEY`. Nie usuwaj starego klucza, dopóki nie potwierdzisz, że stare zamówienia są prawidłowo odszyfrowywane.

## Katalog cen

`catalog.json` odtworzono z dostępnych wariantów i cen w stronach produktów z archiwum `WWW_TF.zip`. Z 21 stron produktów 15 ma co najmniej jedną dostępną opcję pamięci, baterii i stanu. Pozostałe 6 stron jest w HTML oznaczone jako niedostępne w co najmniej jednej wymaganej grupie, więc backend nie przyjmuje ich do zamówienia. Przed przywróceniem sprzedaży tych modeli należy uzupełnić dostępność i ceny w katalogu.

Kalkulator skupu pozostaje wyceną orientacyjną przesyłaną z przeglądarki; ostateczną kwotę zatwierdza administrator.

## Testy

```bash
npm ci
npm run check
npm test
```

Testy jednostkowe nie zastępują integracyjnych testów MongoDB, Stripe i SMTP.
