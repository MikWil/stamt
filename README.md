# Stämt

Gitarrstämmare för mobilen. En markör på en skala visar exakt hur många cent för låg eller för hög strängen är, och strängen bockas av när den ligger rätt och står still.

Välj bland 70 stämningar: standard, drop, öppna, folk och indie samt 7- och 8-strängat.

**Öppna appen: https://mikwil.github.io/stamt/**

## Installera

- **Android (Chrome):** öppna länken och tryck på *Installera som app*.
- **iPhone (Safari):** tryck på Dela och välj *Lägg till på hemskärmen*.

Efter första besöket fungerar appen utan nät. Ljudet behandlas i mobilen och skickas aldrig någonstans.

## Utveckling

Ren HTML, CSS och JavaScript utan byggsteg.

```
npm start        # kör på http://localhost:5174
npm test         # testar tonigenkänningen
npm run icons    # ritar om ikonerna
```

Publiceras från `main` med GitHub Pages.
