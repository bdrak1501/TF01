# Audyt Etapu 1 — TeleFix

## Ustalenia w kodzie wejściowym

- `/login` zwracał hasło administratora jako token.
- `/orders` i `/status` porównywały nagłówek Authorization bezpośrednio z hasłem.
- AES-256-CTR nie uwierzytelnia szyfrogramu; przy braku `ENCRYPT_KEY` kod używał klucza złożonego z 64 zer.
- Backend przyjmował ceny z żądania klienta.
- CORS był włączony globalnie, a ograniczający middleware dodano dopiero po trasach.
- Webhook Stripe tworzył nowy rekord przy każdym przetworzeniu zdarzenia.
- SMTP wyłączało weryfikację certyfikatu TLS.

## Zakres poprawy

- Podpisany token administratora z 8-godzinnym terminem ważności.
- Ochrona endpointów administracyjnych tokenem Bearer.
- Limity prób logowania, API i tworzenia zamówień.
- Ograniczony CORS, nagłówki bezpieczeństwa i walidacja wejścia.
- AES-256-GCM dla nowych danych oraz zgodny odczyt starych rekordów CTR.
- Serwerowy katalog cen produktów i ignorowanie ceny przesłanej przez przeglądarkę.
- Powiązanie sesji Stripe z rekordem zamówienia przed płatnością.
- SMTP z weryfikacją certyfikatu.
- Endpoint `/health`.

## Weryfikacja

- `node --check server.js` — poprawna składnia.
- `node --check pricing.js` — poprawna składnia.
- `npm test` — testy modułu cen.
- Skrypty inline w `login.html` i `admin.html` sprawdzone pod kątem składni JavaScript.

Nie wykonano testów integracyjnych z rzeczywistym kontem MongoDB Atlas, Stripe, SMTP ani inspekcji panelu Render. Przed wdrożeniem wymagane są testy w środowisku testowym i kopia bazy.
