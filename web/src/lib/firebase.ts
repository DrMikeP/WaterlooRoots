import { initializeApp } from 'firebase/app'

// Firebase web config for the `waterlooroots` project. These values are public by design:
// they ship in every Firebase web page. Access control comes from security rules.
export const firebaseConfig = {
  apiKey: 'AIzaSyCt8hidndgAaQX3MzGL92970zvaj75WmdU',
  authDomain: 'waterlooroots.firebaseapp.com',
  projectId: 'waterlooroots',
  storageBucket: 'waterlooroots.firebasestorage.app',
  messagingSenderId: '90516087537',
  appId: '1:90516087537:web:b7d06be938ed890c217f50',
}

export const app = initializeApp(firebaseConfig)
