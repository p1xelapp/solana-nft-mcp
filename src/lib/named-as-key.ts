/**
 * Does a sentence call the address-like text in it a key or a password?
 *
 * A key as wallets export it is 64 bytes and is refused whatever stands beside
 * it (see private-key.ts). This is for the 32 byte ones, which nothing tells
 * from a public address but the words around them: "pk: ...", "my phantom pass
 * is ...". Those are held back until the text is asked alone.
 *
 * It asks whether the word names that text, not whether it is somewhere in the
 * sentence. Matching anywhere refused "when i open my wallet ... my nfts dont
 * show" and, in Japanese, every Yankees card (2026-12-25). So the clause before
 * the text counts, and what follows directly; "my wallet ..." names an address.
 */
const L = "\\p{L}\\p{N}";
const alone = (words: string): string => `(?<![${L}])(?:${words})(?![${L}])`;
/** What a password is for. */
const APP = "(?:wallet|phantom|solflare|backpack|metamask|ledger|trezor|account|seed vault|candy|magic eden|tensor)(?:'?s)?";
// "The key", "my wallet key" and "key: ..." name one; "golden key", "Alicia Keys" and "monkey" are names.
const OWN = `(?:^\\W*|[^${L}\\s]\\s*|(?<![${L}])(?:my|the|this|that|your|our|his|her|kids?|is|was|with|a|to|for|use|used|has|have|import|enter|and|or|same|new|old|own|right|wrong|real|secret|private|priv|pvt|export|exported|signing|signature|says?|${APP})[ _.-])`;
/** Never public, whatever stands beside it. */
const SECRET = [
  alone(
    "pass ?(?:word|code|phrase)s?(?! (?:needed|required|protected|managers?)\\b)|\\p{L}+password|passwd|pass?w(?:ord)?|passwrod|passowrd|pas?swrd|psw?s?wr?d|psw|pwd|pw|pvk|pvt|prvk?(?:ey)?|priv|privat" +
      "|(?:seed|secret|recovery|backup|12|24|twelve)[ _-]?(?:recovery |word )?(?:phrases?|words?)|key ?phrases?|my (?:phrase|words)|phrase(?=\\s*[:=])|mnemonic|credentials?|myseeds?" +
      "|private(?! (?:sales?|mints?|collect\\w+|wallets?|drops?|listings?|clubs?|groups?|auctions?|part(?:y|ies)|sellers?|buyers?|messages?|jets?|pools?|trades?|deals?|offers?|rooms?|chats?|servers?|discord|islands?|address\\w*|accounts?)\\b)" +
      "|secret (?:recovery |seed |wallet |private )?(?:keys?|phrases?|codes?|passwords?|ones?)" +
      "|(?:my|this) (?:old |wallet |phantom |kids )?secret(?=\\W*$|\\W+(?:is|was|to|for|from|ok|okay|safe|works?|working)\\b)|contrase[ñn]as?|semilla|(?:frases?|palabras?|palavras?|parole|phrase|mots?) (?:secret\\p{L}*|segret\\p{L}*|secr[èe]te?s?|de r[ée]cup\\p{L}*|de recupera\\p{L}*|di recupero)|c[óo]digo de recupera\\p{L}*|(?:mi|mis|meu|mon|mio) (?:secretos?|segredo|secret|segreto)" +
      "|senha|mot de passe|mdp|parola (?:mea|d.ordine)|parolam|pass?wort|kennwort|geheimnis|geheimwort|seed wort|wachtwoord|herstelzin|has[łl]o|heslo|jelsz[óo]|salasana|l[öo]senord|[kp]as?sord|kodeord|[şs]ifre(?:m|si|niz)?|kata sandi|m[ậa]t kh[ẩa]u" +
      "|парол\\p{L}*|сид|приватник|(?:сид|секретн|приватн|seed)\\p{L}*[ -](?:фраз|ключ|слов|код)\\p{L}*|фраза (?:восстановления|відновлення)|κωδικ\\p{L}*|\\p{L}?סיסמ\\p{L}*|كلمة (?:المرور|السر)|पासवर्ड",
  ),
  `${OWN}seeds?(?![${L}]| (?:rounds?|nfts?|cards?|one|collections?|vault|sales?|investors?)\\b)`,
  "密码|密碼|口令|私钥|私鑰|助记词|助記詞|秘密鍵|パスワード|(?<![\\p{Script=Katakana}ー\\d])シード(?:フレーズ)?(?![\\p{Script=Katakana}ー])|暗証|암호(?!화폐)|비밀번호|비번|(?<!\\p{Script=Hangul})시드(?!니)|รหัสผ่าน",
].join("|");
/** A key can be public. */
const KEY = [
  `${OWN}(?:keys?\\d?|kye|key ?pairs?)(?![${L}])`,
  alone("(?:my|the|wallet|phantom|solflare|pass|p|s|priv|pvt|secret|seed)[ _-]?keys?\\d?|pks?|p[/.]k\\.?|sk|clave|llave|chave|clé|clef|ma cle|schl(?:[üu]|ue)ssel|chiave|sleutel|klucz\\p{L}*|kľúč|kl[íi][čc]|ключ\\p{L}*|anahtar\\p{L}*|kunci|khóa|aking susi|nyckel|nøgle|nøkkel|avain|kulcs|cheia|κλειδ\\p{L}*|\\p{L}{0,2}מפתח|(?:ال)?مفتاح\\p{L}*|चाबी"),
  "密钥|密鑰|钥匙|鑰匙|金鑰|(?<!公開)鍵|(?<![\\p{Script=Katakana}ー])(?:プライベート|シークレット|ウォレット)?キー(?![\\p{Script=Katakana}ー])|(?<!\\p{Script=Hangul}|공개 )(?:개인|비밀|지갑)? ?키(?:는|가)?(?=\\s|$)|กุญแจ",
].join("|");
/** Ordinary words that only name a secret in the right place. */
const WEAK = "(?:log-?ins?|backup|recovery)(?: (?:codes?|details|info|string))?";
const PIN = "(?:pass|pin(?: number| code)?)";
const IS = `(?:\\s|(?:is|are|was|it|this|here)(?![${L}])|[=:–>→("#\`*-])*`;
const FILL = "(?:(?:that|this|it|which|and|or|as|is|was|are|be|could|may|might|its|it's|that's|thats|the|a|an|my|your|our|with|in|one|really|just|actually|here)[^\\p{L}\\p{N}]+)";
const u = (s: string): RegExp => new RegExp(s, "iu");
const R = {
  secret: u(SECRET),
  keyAtEnd: u(`(?:${KEY})(?:\\s|['"\\]).,:=–>→|/…#("\`*_-]|(?:is|are|was|est|es|ist|è|é|er|är|it'?s|here|this|now|valid|public|me|mea|saya|của tôi|min|mein)(?![${L}])|は|는|가|是|שלי)*$`),
  /** "I leaked my key in a public discord, ...". "My key card" is a card. */
  keyMine: u(`(?<![${L}])(?:my|this) (?:\\w+ )?keys?(?![${L}])(?! (?:cards?|issues?|comics?|chains?|art|holders?)\\b)|(?<![${L}])keys? (?:to|of|for) my\\b`),
  shown: u(`(?<![${L}])(?:here'?s?|this|that|it|its|use|paste|pasted|enter|entered|typed|leaked|posted)(?:'s| is| are)? (?:my|the|a|an) (?:\\w+ ){0,3}?(?:${SECRET}|${KEY})`),
  weakAtEnd: u(`(?:(?:^|[^${L}\\s]\\s*|(?<![${L}])(?:my|the) (?:\\w+ )?)${WEAK}|(?<![${L}])${APP} (?:\\w+ )?(?:${WEAK}|${PIN}))${IS}$|(?<![${L}])backup (?:\\(?phantom|solflare|backpack)\\)?${IS}$`),
  pinSaid: u(`(?:^|[^${L}\\s]\\s*|(?<![${L}])(?:my|the) )${PIN}\\s*(?:is|=|:|->?)\\s*$`),
  weakFor: u(`(?<![${L}])(?:${WEAK}|${PIN}|codes?) (?:for|to|of) (?:my )?${APP}(?: \\w+)?${IS}$`),
  code: u(`(?<![${L}])(?:(?:wallet|access|unlock|security|login|2fa) codes?|my (?:(?!redeem|promo|serial|discount|invite|referral|coupon|gift)\\w+ )?code|the code(?= is|\\s*[:=]))${IS}$`),
  opensWith: u(`(?<![${L}])(?:un ?lock|open|restor|access|get into|import|log ?in ?to|sign ?in ?to)\\w* (?:my )?(?:\\w+ )?(?:wallet|phantom|solflare|backpack|ledger|account) with\\s*[:=]?\\s*$|^\\W*i (?:log|sign) ?in with\\s*$|(?<![${L}])(?:use|type|enter|paste) (?:this|it) to (?:log|sign|get) ?in\\w*[^${L}]*$|(?<![${L}])this (?:gets|lets) (?:me|you|anyone) in(?:to)? my \\w+\\s*$`),
  exported: u(`(?<![${L}])(?:phantom|solflare|backpack|wallet) (?:exported|gave|showed|shows)\\b.{0,20}$|(?<![${L}])export(?:ed)? (?:this|key)\\b|(?<![${L}])import(?:ed|ing)? (?:failed|fails|error)\\b`),
  written: u(`(?<![${L}])wr(?:ote|itten) (?:this|it|them) down (?:when|from|before)\\b|(?<![${L}])(?:keep (?:this|it)(?: one)? (?:safe|secret|private)|confidential|sensitive|k(?=\\s*[:=]))\\s*[:=]?\\s*$`),
  dontShare: u(`(?<![${L}])(?:dont|don'?t|do not|never) (?:tell|share)(?: (?:this|it|anyone|anybody|with))*\\s*[:,]?\\s*$`),
  secretAtEnd: u(`${OWN}(?:secrets?|секретн\\p{L}*)(?:\\s|(?:is|was)(?![${L}])|[=:("'\`*,-])*$`),
  named: u(`^\\W*${FILL}{0,4}(?:(?:real|right|only|same|new|old|good|valid|correct|working|safe|strong|${APP})\\W+){0,2}(?:${SECRET}|(?:${KEY})(?=\\W*$|\\W+(?:to|for|of|does|is|not|and|or)\\b)|(?:keys?|seeds?)(?=\\W*$|\\W+(?:to|for|of) my\\b))|^[^,.;]{0,30}\\b(?:or|and) (?:my |a |the )?(?:private|secret)\\b`),
  secretNamed: u(`^\\W*${FILL}{0,3}secrets?(?:\\W*$|\\W+(?:please|pls)\\b)`),
  weakNamed: u(`^\\W*(?:(?:that|this|it)(?:'?s| is) |its |is |as |[<=-] ?)*(?:(?:my|the|also my) )?(?:${APP} )?(?:${WEAK}|${PIN})(?:\\W*$| (?:to|for|of) my (?:${APP}|new|old)\\b)`),
  opens: u(`^\\W*(?:(?:that|which|it|and|is|what|how|i|use|used|to)\\W+){0,5}(?:un ?locks|opens|restores|(?:gets|lets) (?:me|you|anyone) in(?:to)?|(?:to|i) (?:un ?lock|open|restore|access|get in(?:to)?)) (?:my |the )?(?:\\w+ )?(?:wallet|phantom|solflare|backpack|ledger|account|everything)\\b|^\\W*(?:(?:is|what|i|use|used)\\W+){0,4}to (?:log|sign) ?in\\b|^\\W*is the code (?:for|to|of) my\\b|^\\W*(?:(?:and|so|please|safe|secret)\\W+){0,3}(?:dont|don'?t|do not|never) share (?:this|it)\\b|\\bto write down\\b|^\\W*keep it safe\\b`),
  public: u(`${alone("public (?:\\p{L}+ )?(?:keys?|address|wallet)|pubkey|authority|(?:issuer|candy)(?:'?s)?(?: \\w+)? key|(?:update|royalty|creator|mint|collection|freeze) key|p[úu]blic[ao]|publique|öffentlich\\p{L}*|pubblic[ao]|openbare|publiczn\\p{L}*|(?:публичн|открыт)\\p{L}*|genel|công khai|العام|\\p{L}?ציבורי")}|公開|公钥|公鑰|공개`),
  /** The text is called a wallet, an address or an item. */
  address: /(?:^|[^\p{L}\p{N}])(?:wallet|address|account|nfts?|cards?|mint|token|collection|item|comic|tx|transaction|contract)\s*(?:address|id)?\s*(?:is|was)?[\s:=(-]*$/iu,
  /** "The key to my wallet: ..." */
  keyOfWallet: u(`(?:${SECRET}|${KEY}|(?<![${L}])(?:${WEAK}|${PIN}|codes?|secrets?))\\s*(?:is\\s*)?(?:of|for|to|into)\\b[^,.;:!?]*[\\s:=(-]*$|(?:${SECRET}|${KEY})\\s*(?:(?:my|the|${APP})\\s+)*(?:wallet|account|address)[\\s:=(-]*$`),
  ofAddress: u(`(?:(?:${SECRET}|${KEY}|(?<![${L}])(?:${WEAK}|${PIN}|codes?|secrets?))\\s*(?:is\\s*)?(?:of|for|to|from|into|in|on|when|with)\\b[^,.;:!?]*|(?:${SECRET}|${KEY})\\s*(?:(?:my|the|${APP})\\s+)*(?:wallet|account|address))[\\s:=(-]*$`),
};
const FILLERS = /^(?:(?:its|it's|it|is|here|this|that|heres|here's|thats|that's|the|one|below|following|and|so|please|pls|ok)\W*)*$/i;
/** What is said last before the text. "My seed phrase was stolen, check ..." says "check". */
function lastClause(before: string): string {
  const parts = before.split(/(?<=[,;!?]|\.\s|\n)|(?=\b(?:what|whats|who|whose|why|how|where|when can|can (?:you|i|u)|could you|check|look|show me|did|(?<!\b(?:for|to|of|from|with) )my (?:wallet|address|account) is)\b)/i);
  let at = parts.length - 1;
  let clause = parts[at] ?? "";
  while (at > 0 && !/^\W*(?:is|was)\W*$/i.test(clause) && FILLERS.test(clause.replace(/[^\p{L}\p{N}' ]+/gu, " ").trim())) clause = `${parts[--at] ?? ""}${clause}`;
  return clause;
}
/** `before` and `behind` are the text around what could be the key. */
export function namedAsKey(textBefore: string, textBehind: string): boolean {
  const before = textBefore.slice(-300);
  const behind = textBehind.slice(0, 200);
  if (R.opens.test(behind) || R.weakNamed.test(behind) || R.secretNamed.test(behind)) return true;
  const calledAddress = R.address.exec(before);
  const after = R.named.exec(behind)?.[0];
  if (after !== undefined) {
    // "Is this a public or a private key", asked behind it.
    if (/ (?:or|and) (?:my |a |the )?(?:private|secret)/i.test(after)) return true;
    // "Is my wallet address ... private" asks about an address.
    if (!R.public.test(after) && !(calledAddress && /private\W*$/i.test(after))) return true;
  }
  if (R.written.test(before)) return true;
  if (!behind.trim() && (R.dontShare.test(before) || /^\W*my (?:pass|pin|2fa)\s*$/i.test(before))) return true;
  if (/\b(?:typed|pasted|entered|put)\s*$/i.test(before) && /^\W*(?:in|into|on|to) (?:(?:the|a|that|this) )?(?:\w+ )?(?:site|website|page|form|box|import)\b/i.test(behind)) return true;

  const clause = lastClause(before);
  if (calledAddress) {
    if (!R.ofAddress.test(clause)) return false;
    if (/wallet|address|account/i.test(calledAddress[0]) && R.keyOfWallet.test(clause)) return true;
  }
  // "Do I need my private key to sell ...": what is sold is no key.
  if (/\b(?:list|sell|see|view|move|buy|transfer|stake|unstake|burn|delist)\s*$/i.test(clause)) return false;
  if (R.secret.test(clause)) return true;
  if (!R.public.test(clause) && (R.shown.test(before) || R.keyAtEnd.test(clause) || R.keyMine.test(clause))) return true;
  return [R.secretAtEnd, R.weakAtEnd, R.pinSaid, R.weakFor, R.code, R.opensWith, R.exported].some((named) => named.test(clause));
}
