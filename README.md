# Stämt

Gitarrstämmare för mobilen. Strängen på skärmen är mätaren: den böjer sig åt vänster när tonen är för låg, åt höger när den är för hög, och står rak när strängen är stämd.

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
