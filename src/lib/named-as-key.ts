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
const OWN = `(?:^\\W*|[^${L}\\s]\\s*|(?<![${L}])(?:my|the|this|that|your|our|his|her|their|kids?|mein|meine|meinen|minha|meu|mi|tu|ma|mon|la|mia|mio|mijn|m[óo]j|moja|min|mitt|master|main|backup|second|other|burner|solana|sol|crypto|dads?|moms?|brothers?|sisters?|wifes|husbands?|friends?|is|was|with|a|to|for|use|used|has|have|import|enter|and|or|same|new|old|own|right|wrong|real|secret|private|priv|pvt|export|exported|from|restoring|restore|load|signing|signature|says?|${APP})[ _.-])`;
/** Never public, whatever stands beside it. */
const SECRET = [
  alone(
    "pass ?(?:word|code|phrase)s?(?! (?:needed|required|protected|managers?|problems?|resets?|page|screen)\\b)|(?!pass ?word)\\p{L}+password|passwd|(?!password)pass?w(?:ord)?|(?!password)pass?worl?d?|passw?o?rld|p[as]{1,3}w(?:or|ro)d|passwrod|passowrd|pas?swrd|psw?s?wr?d|psw|pwd|pw|pvk|pvt|prvk?(?:ey)?|priv(?=\\W*$)|privat(?=\\W*$)" +
      "|(?:se[ea]?d|secret|recove?ry|backup|12|24|twelve|zw[öo]lf|doze|doce)[ _-]?(?:recovery |word )?(?:phrases?|phases?|prases?|frases?|words?|w[öo]rter|palavras|palabras)|(?:seed|recovery|backup) codes?|id\\.json|keypair\\.json|key ?phrases?|my (?:phrase|words)(?! (?:on|about|for)\\b)|phrase(?=\\s*[:=])|(?:wallet|phantom|solflare) (?:phrase|words)|m[ne]*monics?|credentials?|myseeds?" +
      "|(?<!\\b(?:is|are|was|make|keep|made|set) (?:my |the |this |a )?(?:\\p{L}+ ){0,2})private(?=\\W*$)|private[ _-]?(?:keys?|k\\p{L}{0,3}|codes?|phrases?|words?|seeds?|string|one)|privt?e? key|pi?rv?i?[ae]?v?te? key" +
      "|secret (?:recovery |seed |wallet |private )?(?:keys?|phrases?|frases?|codes?|passwords?)" +
      "|(?:my|this) (?:old |wallet |phantom |kids )?secret(?=\\W*$|\\W+(?:is|was|to|for|from|ok|okay|safe|works?|working)\\b)|contrase[ñn]as?|semilla|(?:frases?|palabras?|palavras?|parole|phrase|mots?) (?:secret\\p{L}*|segret\\p{L}*|secr[èe]te?s?|de r[ée]cup\\p{L}*|de recupera\\p{L}*|di recupero)|c[óo]digo de recupera\\p{L}*|(?:mi|mis|meu|mon|mio) (?:secretos?|segredo|secret|segreto)" +
      "|senha|mot de passe|mdp|parola (?:mea|d.ordine)|parolam|pass?wort|kennwort|geheimnis|geheimwort|seed wort|wachtwoord|herstelzin|has[łl]o|heslo|jelsz[óo]|salasana|l[öo]senord|[kp]as?sord|kodeord|[şs]ifre(?:m|si|niz)?|kata sandi|fras[ae] pemulihan|kunci (?:pribadi|privat)|m[ậa]t kh[ẩa]u|kh[óo]a ri[êe]ng(?: t[ưu])?|c[ụu]m t[ừu] kh[ôo]i ph[ụu]c|(?:klucz|fraz[ae]|has[łl]o) (?:prywatn\\p{L}*|odzyskiwania)" +
      "|парол\\p{L}*|сид|приватник|(?:сид|секретн|приватн|seed)\\p{L}*[ -](?:фраз|ключ|слов|код)\\p{L}*|фраза (?:восстановления|відновлення)|κωδικ\\p{L}*|\\p{L}?סיסמ\\p{L}*|كلمة (?:المرور|السر|مرور|سر)|(?:kurtarma|gizli) (?:kelime|ifade|anahtar)\\p{L}*|عبارة (?:الاسترداد|الاستعادة|السر)|पासवर्ड|(?:प्राइवेट|निजी|सीक्रेट) (?:की|कुंजी)|(?:सीड|रिकवरी) (?:फ्रेज़?|वाक्यांश)",
  ),
  `${OWN}seeds?(?![${L}]| (?:of (?!my)|rounds?|nfts?|cards?|one|collections?|vault|sales?|investors?)\\b)`,
  "密码|密碼|口令|私钥|私鑰|助记词|助記詞|秘密鍵|パスワード|復元フレーズ|リカバリーフレーズ|(?<![\\p{Script=Katakana}ー\\d])シード(?:フレーズ)?(?![\\p{Script=Katakana}ー])|暗証|암호(?!화폐)|비밀번호|비번|(?<!\\p{Script=Hangul})시드(?!니)|รหัสผ่าน",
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
const IS = `(?:\\s|,(?= it'?s )|(?:is|are|was|it|its|it's|this|here)(?![${L}])|[=:–>→("#\`*-])*`;
/** "Key card", "key issue", "key art": no key. */
const NOT_A_THING = `(?! (?:cards?|issues?|comics?|books?|chains?|art|holders?|things?|points?|traits?|facts?|differences?|moments?|rookies?|appearances?|pickups?|first|one|west|batman|superman|spider\\p{L}*|dates?|players?|stats?|collectibles?)(?![${L}]))`;
const FILL = "(?:(?:that|this|it|which|and|or|as|is|was|are|be|could|may|might|its|it's|that's|thats|the|a|an|my|your|our|with|in|one|really|just|actually|here)[^\\p{L}\\p{N}]+)";
/*
 * In a group that repeats without an end no word may match in two ways, not by
 * standing there twice ("är") and not beside a shorter form of it ("its " and
 * "it" with "s "): each repeat then doubles the work, and 28 of them stopped the
 * server for everybody. test/newest-drop.mjs repeats every word of this file.
 */
const u = (s: string): RegExp => new RegExp(s, "iu");
const R = {
  secret: u(SECRET),
  keyAtEnd: u(`(?:${KEY})(?:\\s|['"\\]).,:=–>→|/…#("\`*_-]|(?:is|are|was|est|es|é|to|este|är|ist|الخاص|هو|هي|بي|הפרטי|riêng|è|er|it'?s|here|this|now|valid|public|me|mea|saya|của tôi|min|mein)(?![${L}])|は|는|가|是|שלי)*$`),
  /** "The key from phantom is ...", "key i found: ...". */
  keyThen: u(`(?:^\\W*|[^${L}\\s]\\s*|(?<![${L}])(?:my|the|this|a|our|his|her|their|only) (?:\\w+ )?)keys?${NOT_A_THING}(?: (?!to (?!my)|of )[^\\s,.;!?]+){1,6}?(?: (?:is|was|says?)\\s*[:=]?|\\s*[:=)\\]]+)\\s*$`),
  /** "I leaked my key in a public discord, ...". "My key card" is a card. */
  keyMine: u(`(?<![${L}])(?:my|this) (?:\\w+ )?keys?(?![${L}])${NOT_A_THING}|(?<![${L}])keys? (?:to|of|for) my\\b`),
  shown: u(`(?<![${L}])(?:here|this|that|it)(?:'?s| is) (?:my|the|a|an) (?:\\w+ ){0,3}?(?:${SECRET}|(?:${KEY}|seeds?(?! of))${NOT_A_THING})`),
  weakAtEnd: u(`(?:(?:^|[^${L}\\s]\\s*|(?<![${L}])(?:my|the) (?:(?:old|new|only|other|${APP}) )?)${WEAK}|(?<![${L}])${APP} (?:\\w+ )?${WEAK}|(?<![${L}])(?!candy|magic|tensor)${APP} (?:\\w+ )?${PIN})${IS}$|(?<![${L}])backup (?:\\(?phantom|solflare|backpack)\\)?${IS}$`),
  pinSaid: u(`(?:^|[^${L}\\s]\\s*|(?<![${L}])(?:my|the) )${PIN}\\s*(?:is|=|:|->?)\\s*$`),
  weakFor: u(`(?<![${L}])(?:${WEAK}|${PIN}|codes?) (?:for|to|of) (?:my )?${APP}(?: \\w+)?${IS}$`),
  code: u(`(?<![${L}])(?:(?:wallet|access|unlock|security|login|2fa) codes?|my (?:(?:${APP}|old|new|secret|private|pin|safe) )?code|the code(?= is|\\s*[:=]))${IS}$`),
  opensWith: u(`(?<![${L}])(?:un ?lock|open|restor|access|get into|import|log ?in ?to|sign ?in ?to)\\w* (?:my )?(?:\\w+ )?(?:wallet|phantom|solflare|backpack|ledger|account) with\\s*[:=]?\\s*$|^\\W*i (?:log|sign) ?in with\\s*$|(?<![${L}])(?:use|type|enter|paste) (?:this|it) to (?:log|sign|get) ?in\\w*[^${L}]*$|(?<![${L}])this (?:gets|lets) (?:me|you|anyone) in(?:to)? my \\w+\\s*$`),
  exported: u(`(?<![${L}])(?:phantom|solflare|backpack|wallet) (?:exported|gave me|(?:showed|shows) (?:my|the|a|this) (?:\\w+ )?(?:${SECRET}|keys?))\\b.{0,20}$|(?<![${L}])export(?:ed)? (?:this|key)\\b|(?<![${L}])import(?:ed|ing)? (?:failed|fails|error)\\b`),
  /** "Whoever holds ... controls my wallet": both halves, for "does anyone have ..." asks for a card and "... owns my nfts now" is a thief. */
  holder: u(`(?<![${L}])(?:who(?: ?ever)?|any(?:one|body)|some(?:one|body)|nobody|no one) (?:\\w+ )?(?:with|has|have|had|holds?|knows?|gets?|sees?|finds?)\\s*$`),
  controls: u(`^\\W*(?:\\w+ ){0,2}(?:controls?|owns?|can (?:take|move|steal|empty|drain|open|get into)|gets?) (?:all )?(?:my|the|your) (?:\\w+ )?(?:wallet|nfts?|funds|money|cards|crypto|coins|account)\\b`),
  /** "... is what nobody is supposed to see". */
  power: u(`^[^.;!?]{0,60}\\b(?:keep (?:it|this|that) (?:offline|secret)|(?:said|says|told me|and) (?:to )?keep (?:it|this|that) (?:\\w+ )?(?:safe|private|hidden)|(?:nobody|no one) (?:else )?(?:(?:is|was) (?:supposed|meant|allowed) to|(?:should|must|may) (?:ever )?(?:see|know|have|get|find|read))\\b|whoever has (?:it|this)\\b)|^[^.,;!?]{0,25}\\b(?:i|to) (?:enter|type|use|put in) to (?:get in|unlock|log ?in|sign ?in|open)(?:to|side)?\\b(?!(?: to| on)? (?:magic|candy|opensea|tensor|discord))|^\\W*to (?:unlock it|(?:unlock|open) (?:my|the) (?:app|wallet|phantom|phone|account))\\b(?! i need)`),
  written: u(`(?<![${L}])wr(?:ote|itten) (?:this|it|them) down (?:when|from|before)\\b|(?<![${L}])(?:keep (?:this|it)(?: one)? (?:safe|secret|private)|confidential|sensitive|k(?=\\s*[:=]))\\s*[:=]?\\s*$`),
  dontShare: u(`(?<![${L}])(?:dont|don'?t|do not|never) (?:tell|share)(?: (?:this|it|anyone|anybody|with))*\\s*[:,]?\\s*$`),
  secretAtEnd: u(`${OWN}(?:secrets?|секретн\\p{L}*)(?:\\s|(?:is|was)(?![${L}])|[=:("'\`*,-])*$`),
  named: u(`^\\W*${FILL}{0,4}(?:(?:real|right|only|same|new|old|good|valid|correct|working|safe|strong|${APP})\\W+){0,2}(?:${SECRET}|(?:${KEY})(?=\\W*$|\\W+(?:to|for|of|does|is|not|and|or)\\b)|(?:keys?|seeds?)(?=\\W*$|\\W+(?:to|for|of) my\\b))|^\\W*private or public\\b(?! (?:mint|sale|drop|collection|listing|nft)s?\\b)|^[^,.;]{0,30}\\b(?:or|and) (?:my |a |the )?(?:private|secret)(?=\\W*$|\\W+(?:keys?|one)\\b)`),
  /** "... oops that was my private key": what was pasted is named afterwards. "... I lost my key" is about another. */
  saidLater: u(
    `^(?!\\W*(?:is|are|was|has|and)\\b[^,.;!?\\n]*\\b(?:lost|forgot\\w*|stole\\w*|without|need\\w*|never|gave)\\b)[^,;?]{0,45}?(?<![${L}])(?:that|thats|that's|this|it|its|it's|is|was|as|says?|said|like|called|labell?ed|maybe|probably|be|to|oops|sorry|page)\\W+(?:(?:is|was|the|my|a|our|his|her|private|old|real|actually)\\W+){0,3}(?:(?:${SECRET})|(?<=(?:my|the|a|our|his|her|old|real)\\W+)keys?${NOT_A_THING}(?![${L}])(?! (?:to|of) (?!my)))`,
  ),
  myKeyBehind: u(`^\\W*(?:(?:my|his|her|our) (?:\\w+ )?|the )?keys?${NOT_A_THING}(?=\\W*$|\\W*[,.:]|\\W+(?:i|that|from|please|pls|what|why|can|could|how|doesn'?t|won'?t|isn'?t|not|is|phantom|solflare)(?![${L}]))`),
  /** "... my password was stolen" tells of a theft, and nobody pastes what was taken. */
  gone: u(`^\\W*(?:my |the )?(?:wallet |phantom |solflare )?(?:${SECRET}|keys?) (?:was|were|is|are|got|has been|have been) (?:\\w+ )?(?:stolen|lost|hacked|taken|gone|missing|changed)(?![${L}])`),
  /** The same in other languages, and "... so um, yes, the private one". */
  copula: u(`^[^.;!?\\n]{0,40}?(?:(?<![${L}])(?:das|dies|es|ist|war|c'?est|c'?etait|c'était|est|sont|sono|bu|itu|sao|são|é|era|e|è|es|son|is|was|to|to jest|adalah|ini|là|la|yes|yeah|its|it's|thats|that's|this|are|those are|these are|the)[^\\p{L}\\p{N}]+(?:\\p{L}+[^\\p{L}\\p{N}]+){0,3}?|これが|これは|هذه هي |هذا هو |هذه )(?:${SECRET})(?!\\W+(?:was|got|has been|is|safe|for|to|page|not|lost|stolen)\\b)`),
  /** "What does ... open? It's my secret key". */
  itsMine: u(`(?<![${L}])(?:its|it's|that's|thats|this is|those are|these are) (?:my|our|the) (?:\\w+ ){0,2}?(?:${SECRET})|^[^.;!?]{0,20}(?<![${L}])(?:copied|pasted|sent|typed|posted) (?:my|the) (?:${SECRET}|(?:\\w+ )?keys?)[^.;!?]{0,20}(?<![${L}])(?:accident\\w*|mistake|wrong|instead)`),
  /** "He asked for my seed and i gave him ...", "Support: what is your key? Me: ...". */
  handed: u(`(?<![${L}])(?:ask(?:s|ed|ing)?|want(?:s|ed)?|need(?:s|ed)?|send|give|tell|paste|enter|share|what'?s?|whats)(?![${L}])[^.!]{0,40}(?:${SECRET}|keys?|seeds?|login)(?![${L}])[^]{0,30}(?:(?<![${L}])i (?:just |then )?(?:gave|typed|sent|told|entered|pasted|put|wrote|said)(?: (?:him|her|them|it|in|you|back)){0,2}|(?<![${L}])(?:me|customer|user|victim)\\s*:)[\\s:]*$`),
  secretNamed: u(`^\\W*${FILL}{0,3}secrets?(?:\\W*$|\\W+(?:please|pls)\\b)`),
  weakNamed: u(`^\\W*(?:(?:that|this|it)(?:'?s| is) |is |as |[<=-] ?)*(?:(?:my|the|also my) )?(?:${APP} )?(?:${WEAK}|${PIN})(?:\\W*$| (?:to|for|of) (?:my|the) (?:${APP}|new|old)\\b)`),
  opens: u(`^\\W*(?!(?:how|and|i)\\b)(?:(?:that|which|it|and|is|what|how|i|use|used|to)\\W+){0,5}(?:un ?locks|opens|restores|(?:gets|lets) (?:me|you|anyone) in(?:to)?|(?:to|i) (?:un ?lock|open|restore|access|get in(?:to)?)) (?:my |the )?(?:\\w+ )?(?:wallet|phantom|solflare|backpack|ledger|account|everything)\\b|^\\W*(?:(?:is|what|i|use|used)\\W+){0,4}to (?:log|sign) ?in\\b(?!(?: to| on)? (?:magic|candy|opensea|tensor|discord))|^\\W*is the code (?:for|to|of) my\\b|^\\W*(?:(?:and|so|please|safe|secret)\\W+){0,3}(?:dont|don'?t|do not|never) share (?:this|it)\\b|^[^,.;]{0,30}\\bto write down\\b|^\\W*keep it safe\\b`),
  public: u(`${alone("public (?:\\p{L}+ )?(?:keys?|address|wallet)|pubkey|authority|(?:issuer|candy)(?:'?s)?(?: \\w+)? key|(?:update|royalty|creator|mint|collection|freeze) key|p[úu]blic[ao]|publique|öffentlich\\p{L}*|pubblic[ao]|openbare|publiczn\\p{L}*|(?:публичн|открыт)\\p{L}*|genel|công khai|العام|\\p{L}?ציבורי")}|公開|公钥|公鑰|공개`),
  /** The text is called a wallet, an address or an item. */
  address: /(?:^|[^\p{L}\p{N}])(?:wallet|address|account|nfts?|cards?|mint|token|collection|item|comic|tx|transaction|contract)\s*(?:address|id)?\s*(?:is|was)?[\s:=(-]*$/iu,
  /** "The key to my wallet: ..." */
  keyOfWallet: u(`(?:${SECRET}|${KEY}|(?<![${L}])(?:${WEAK}|${PIN}|codes?|secrets?))\\s*(?:is\\s*)?(?:of|for|to|into)\\b[^,.;:!?]*[\\s:=(-]*$|(?:${SECRET}|${KEY})\\s*(?:(?:my|the|${APP})\\s+)*(?:wallet|account|address)[\\s:=(-]*$`),
  ofAddress: u(`(?:(?:${SECRET}|${KEY}|(?<![${L}])(?:${WEAK}|${PIN}|codes?|secrets?))\\s*(?:is\\s*)?(?:of|for|to|from|into|in|on|when|with)\\b[^,.;:!?]*|(?:${SECRET}|${KEY})\\s*(?:(?:my|the|${APP})\\s+)*(?:wallet|account|address))[\\s:=(-]*$`),
};
const FILLERS = /^(?:(?:its|it's|it|is|here|this|that|heres|here's|thats|that's|the|one|below|following|and|so|please|pls|ok|currently|now|was|yes|yeah|namely|which|basically)\W*)*$/i;
/**
 * The key is there for something, and the text is that thing: "asks for my key to unlock ...",
 * "my seed phrase opens ...", "a different address, not ...". In Korean or German "forgot" stands behind.
 */
const FOR_ANOTHER = new RegExp(
  "\\b(?:moved|sent|transferred|went|swept|drained) (?:\\w+ ){0,3}to\\s*$|\\b(?:to|before|without|for) (?:\\w+ )?(?:see|show|fix|verify|unlock|trade|get|give|claim|recover|restore|access|open|check|mint|sell|buy|list|move|send|receive|return|release|help|save|view|transfer|stake|unstake|burn|delist)(?:ing)?(?: (?:me|you|back|in|into|up|out|for|with|my|the|at)){0,2}\\s*$" +
    "|\\b(?:opens?|gives? me|gave me|belongs? to|leads? to|goes to|shows? me|shows|controls?|derives?|not|than)\\s*$" +
    `|(?:${SECRET})[^,.]{0,14}(?:잊|잃|भूल|忘れ|なくし|unuttu|kaybet|vergess|verlor)`,
  "iu",
);
/** Does the clause go on to something the key is only there for? */
export const isForAnother = (clause: string): boolean => FOR_ANOTHER.test(clause) && !/\b(?:phantom|solflare|backpack|wallet|it|app|screen|page|export) (?:gave me|shows? me|shows)\s*$|\b(?:does|will|can|would) (?:this|my|the) \w+ open\s*$/i.test(clause);
/** What is said last before the text. "My seed phrase was stolen, check ..." says "check". */
export function lastClause(before: string): string {
  const parts = before.split(/(?<=[,;!?،，、。]|\.\s|\n)|(?=\b(?:what|whats|who|whose|why|how|where|when can|can (?:you|i|u)|could you|check|look|show me|did|but|and|so|then|(?<!\b(?:for|to|of|from|with) )my (?:wallet|address|account) is)\b)/i);
  let at = parts.length - 1;
  let clause = parts[at] ?? "";
  // "I forgot my password, ...": nothing joins the two.
  if (at > 0 && !clause.trim() && /\b(?:lost|forgot\w*|stole\w*)\b|忘|نسي/i.test(parts[at - 1]!)) return clause;
  while (at > 0 && !/^\W*(?:is|was|and|so)\W*$/i.test(clause) && FILLERS.test(clause.replace(/[^\p{L}\p{N}' ]+/gu, " ").trim())) clause = `${parts[--at] ?? ""}${clause}`;
  return clause;
}
/** `before` and `behind` are the text around what could be the key. */
export function namedAsKey(textBefore: string, textBehind: string): boolean {
  // "My public key, not the private one".
  const notThat = /\bnot (?:the|my|a) (?:public|private)(?: one| key)?\b/gi;
  const before = textBefore.slice(-300).replace(notThat, "");
  const behind = textBehind.slice(0, 200).replace(notThat, "");
  const calledAddress = R.address.exec(before);
  if (R.itsMine.test(behind) && !R.gone.test(behind)) return true;
  if ((!calledAddress && R.opens.test(behind)) || R.weakNamed.test(behind) || R.secretNamed.test(behind)) return true;
  const elsewhere = /^\W*(?:where|how|what|why|who|when|can|do|does|did|but|and|has|have|had|in|on|from)\b|\b(?:lost|forgot\w*|stolen?|without|needs?|needed|never|gave|asked|asks|wants?|changed|reset)\b/i.test(behind.split(/[.;!?\n]/)[0] ?? "");
  if (!R.public.test(behind) && !/^\W*where\b/i.test(behind) && !R.gone.test(behind) && (R.saidLater.test(behind) || R.myKeyBehind.test(behind) || (!elsewhere && R.copula.test(behind)))) return true;
  if ((!calledAddress && R.power.test(behind)) || (R.holder.test(before) && R.controls.test(behind))) return true;
  const after = R.named.exec(behind)?.[0];
  if (after !== undefined && !R.gone.test(behind)) {
    // "Is this a public or a private key", asked behind it.
    if (/ (?:or|and) (?:my |a |the )?(?:private|secret)/i.test(after)) return true;
    // "Is my wallet address ... private" asks about an address.
    const asksOfSale = /\b(?:sale|mint|drop|listing|auction|transfer|collection)s? (?:of|for)\s*$/i.test(before);
    if (!R.public.test(after) && !((calledAddress || asksOfSale) && /private\W*$/i.test(after))) return true;
  }
  if (R.written.test(before)) return true;
  if (!behind.trim() && (R.dontShare.test(before) || /^\W*my (?:pass|pin|2fa)\s*$/i.test(before))) return true;
  if (/\b(?:typed|pasted|entered|put)\s*$/i.test(before) && /^\W*(?:in|into|on|to) (?:(?:the|a|that|this) )?(?:\w+ )?(?:site|website|page|form|box|import)\b/i.test(behind)) return true;

  const clause = lastClause(before);
  if (calledAddress) {
    if (!R.ofAddress.test(clause)) return false;
    if (/wallet|address|account/i.test(calledAddress[0]) && R.keyOfWallet.test(clause)) return true;
  }
  // "Here is my key, what is in it ...".
  if ((R.shown.test(before) || R.handed.test(before)) && !R.public.test(before)) return true;
  if (isForAnother(clause)) return false;
  // "Do I need my private key to sell ...": what is sold is no key.
  if (/\b(?:list|sell|see|view|move|buy|transfer|stake|unstake|burn|delist)\s*$/i.test(clause)) return false;
  if (R.secret.test(clause)) return true;
  if (!R.public.test(clause) && (R.keyAtEnd.test(clause) || R.keyThen.test(clause) || R.keyMine.test(clause))) return true;
  return [R.secretAtEnd, R.weakAtEnd, R.pinSaid, R.weakFor, R.code, R.opensWith, R.exported].some((named) => named.test(clause));
}
