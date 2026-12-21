const BRAND = 'Waterloo Roots'
export const HOME_TITLE = `${BRAND} · How Waterloo's tech companies grew`

/** Browser tab title with the brand first, so a truncated tab still reads "Waterloo Roots". */
export const pageTitle = (subject?: string) => (subject ? `${BRAND} · ${subject}` : HOME_TITLE)
