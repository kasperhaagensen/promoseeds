// Mails til forhandlere på deres eget sprog. {navn} og {link} udfyldes ved afsendelse.
const MAILS = {
  adgangskode: {
    da: ["Vælg din adgangskode til Promo Seeds", `Hej

Åbn linket for at vælge din adgangskode til forhandlerlogin:
{link}

Linket virker i 1 time og kan bruges én gang.
Har du ikke bedt om det, kan du se bort fra denne mail.

Promo Seeds
`],
    no: ["Velg passord til Promo Seeds", `Hei

Åpne lenken for å velge passord til forhandlerinnloggingen:
{link}

Lenken virker i 1 time og kan brukes én gang.
Hvis du ikke har bedt om dette, kan du se bort fra e-posten.

Promo Seeds
`],
    sv: ["Välj ditt lösenord till Promo Seeds", `Hej

Öppna länken för att välja ditt lösenord till återförsäljarinloggningen:
{link}

Länken gäller i 1 timme och kan användas en gång.
Om du inte har bett om detta kan du bortse från mejlet.

Promo Seeds
`],
    fi: ["Valitse salasanasi Promo Seedsiin", `Hei

Avaa linkki ja valitse salasana jälleenmyyjän kirjautumiseen:
{link}

Linkki on voimassa 1 tunnin, ja sitä voi käyttää yhden kerran.
Jos et ole pyytänyt tätä, voit jättää viestin huomiotta.

Promo Seeds
`],
    en: ["Choose your password for Promo Seeds", `Hello

Open the link to choose your password for the reseller login:
{link}

The link works for 1 hour and can be used once.
If you did not ask for this, you can ignore this email.

Promo Seeds
`],
  },
  invitation: {
    da: ["Din adgang til Promo Seeds", `Hej {navn}

Du har fået en bruger hos Promo Seeds. Åbn linket, og vælg din egen adgangskode:
{link}

Linket virker i {dage} dage og kan bruges én gang. Derefter logger du ind med din e-mail og adgangskode.

Venlig hilsen
Promo Seeds
`],
    no: ["Din tilgang til Promo Seeds", `Hei {navn}

Du har fått en bruker hos Promo Seeds. Åpne lenken og velg ditt eget passord:
{link}

Lenken virker i {dage} dager og kan brukes én gang. Deretter logger du inn med e-post og passord.

Vennlig hilsen
Promo Seeds
`],
    sv: ["Din åtkomst till Promo Seeds", `Hej {navn}

Du har fått en användare hos Promo Seeds. Öppna länken och välj ditt eget lösenord:
{link}

Länken gäller i {dage} dagar och kan användas en gång. Därefter loggar du in med din e-post och ditt lösenord.

Vänliga hälsningar
Promo Seeds
`],
    fi: ["Käyttäjätunnuksesi Promo Seedsiin", `Hei {navn}

Sinulle on luotu käyttäjä Promo Seedsiin. Avaa linkki ja valitse oma salasanasi:
{link}

Linkki on voimassa {dage} päivää, ja sitä voi käyttää yhden kerran. Sen jälkeen kirjaudut sisään sähköpostilla ja salasanalla.

Ystävällisin terveisin
Promo Seeds
`],
    en: ["Your access to Promo Seeds", `Hello {navn}

A user has been created for you at Promo Seeds. Open the link and choose your own password:
{link}

The link works for {dage} days and can be used once. After that, log in with your email and password.

Kind regards
Promo Seeds
`],
  },
  godkendt: {
    da: ["I er godkendt som forhandler hos Promo Seeds", `Hej {navn}

I er nu godkendt som forhandler. Log ind her for at se priser, teste jeres grafik og hente fotos:
{link}

Venlig hilsen
Promo Seeds
`],
    no: ["Dere er godkjent som forhandler hos Promo Seeds", `Hei {navn}

Dere er nå godkjent som forhandler. Logg inn her for å se priser, teste grafikken deres og laste ned bilder:
{link}

Vennlig hilsen
Promo Seeds
`],
    sv: ["Ni är godkända som återförsäljare hos Promo Seeds", `Hej {navn}

Ni är nu godkända som återförsäljare. Logga in här för att se priser, testa er grafik och ladda ner bilder:
{link}

Vänliga hälsningar
Promo Seeds
`],
    fi: ["Teidät on hyväksytty Promo Seedsin jälleenmyyjäksi", `Hei {navn}

Teidät on nyt hyväksytty jälleenmyyjäksi. Kirjautukaa sisään tästä, niin näette hinnat, voitte testata painotiedostonne ja ladata kuvia:
{link}

Ystävällisin terveisin
Promo Seeds
`],
    en: ["You have been approved as a reseller at Promo Seeds", `Hello {navn}

You have now been approved as a reseller. Log in here to see prices, test your artwork and download photos:
{link}

Kind regards
Promo Seeds
`],
  },
};
export function mail(kind, lang, values) {
  const [subject, text] = MAILS[kind][lang] || MAILS[kind].da;
  return { subject, text: text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? "") };
}
