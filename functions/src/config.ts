import { setGlobalOptions } from 'firebase-functions/v2'

// Keep compute next to Firestore in Toronto, and cap scale so a traffic spike can't run up costs.
// Imported first by every module that defines a function: ES imports run before the importing
// module's own body, so setting this inside index.ts would be too late for functions defined elsewhere.
setGlobalOptions({ region: 'northamerica-northeast2', maxInstances: 5 })
