// Who takes the bike and pays for it. Blank, "Bikers" and "Malik Recondition" are all the recondition.
export const RECON = "Malik Recondition";
export const partyKey = (p) => {
  const s = String(p || "").trim().replace(/\s+/g, " ");
  return !s || /^(bikers?( phidim)?|malik( recondition)?|recondition)$/i.test(s) ? "" : s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
};
export const partyName = (p) => partyKey(p) || RECON;
