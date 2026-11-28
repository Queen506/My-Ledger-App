// Signed-out state survives the reload that logout() triggers, so the reloaded page shows the login screen.
export const getAuth = () => ({});
export const signInWithEmailAndPassword = async () => {};
export const signOut = async () => { sessionStorage.setItem('__signedOut', '1'); };
export const onAuthStateChanged = (auth, cb) => setTimeout(() => cb(sessionStorage.getItem('__signedOut') ? null : { uid: 'test' }), 0);
