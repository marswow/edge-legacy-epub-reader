/**
 * Offline Local NLX Linguistic Engine for Legacy Edge Learning Tools
 *
 * Implements the exact JSON request/response schema expected by
 * `LearningTools.DocumentComprehensionTools` in `bookviewer.js`
 * (`GetLinguisticModel` -> `LinguisticModelResponse`) so Syllables,
 * Nouns, Verbs, Adjectives, and Line Labels work 100% locally offline!
 */
window.EdgeLegacyLocalNLX = (function () {
  const STOP_WORDS = new Set([
    'the','a','an','and','or','but','if','then','else','when','while','where','how','what','which','who','whom','whose',
    'that','this','these','those','it','its','he','him','his','she','her','hers','they','them','their','we','us','our',
    'you','your','i','me','my','in','on','at','to','for','of','with','by','from','as','into','through','during','before',
    'after','above','below','between','under','over','about','against','among','within','without','along','across','not',
    'no','nor','so','yet','than','too','very','just','also','only','even','now','here','there','all','each','every','both',
    'few','more','most','other','some','such','any','own','same','still','ever','never','always','often','again','once',
  ]);

  const COMMON_VERBS = new Set([
    'is','are','was','were','be','been','being','have','has','had','do','does','did','will','would','shall','should',
    'can','could','may','might','must','make','makes','made','take','takes','took','give','gives','gave','get','gets',
    'got','go','goes','went','come','comes','came','see','sees','saw','know','knows','knew','think','thinks','thought',
    'find','finds','found','use','uses','used','read','reads','write','writes','wrote','show','shows','showed','open',
    'opens','opened','close','closes','closed','keep','keeps','kept','turn','turns','turned','start','starts','started',
    'stop','stops','stopped','click','clicks','clicked','select','selects','selected','search','searches','searched',
    'highlight','highlights','highlighted','attach','attaches','jump','jumps','jumped','change','changes','changed',
    'ensure','ensures','ensured','stands','stand','stood','praised','praise','introduced','introduce','paired','pair',
    'forcing','force','forced','losing','lose','lost','scans','scan','scanned','displays','display','displayed','dims',
    'dim','dimmed','appears','appear','appeared','persists','persist','persisted','choose','chose','add','adds','added',
    'try','tries','tried','testing','test','tests','tested','work','works','worked','run','runs','ran','load','loads',
    'loaded','render','renders','rendered','support','supports','supported','allow','allows','allowed','create','creates',
    'created','build','builds','built','save','saves','saved','sync','syncs','move','moves','moved','play','plays',
  ]);

  const COMMON_ADJECTIVES = new Set([
    'good','great','new','old','legacy','classic','native','digital','clean','modern','simple','complex','full','empty',
    'real','exact','fast','slow','smooth','crisp','clear','dark','light','warm','bright','soft','wide','narrow','short',
    'long','small','medium','large','extra','first','last','next','previous','current','active','visible','hidden','local',
    'open','free','personal','entire','built','natural','spoken','yellow','green','blue','pink','red','white','black',
    'gray','sepia','generous','balanced','instant','desktop','standalone','special','specific','standard','common','main',
    'right','left','top','bottom','high','low','rich','true','false','valid','ready','automatic','manual','silent',
    'surrounding','typographic','canonical','accessible','interactive','reflowable','fixed','original','authentic',
  ]);

  const COMMON_NOUNS = new Set([
    'book','books','page','pages','chapter','chapters','text','word','words','sentence','sentences','paragraph','paragraphs',
    'reader','readers','reading','browser','browsers','engine','viewer','system','feature','features','tool','tools',
    'mode','modes','theme','themes','font','fonts','size','sizes','margin','margins','height','heights','width','widths',
    'color','colors','highlight','highlights','note','notes','bookmark','bookmarks','search','result','results','match',
    'matches','snippet','snippets','menu','bar','panel','button','icon','screen','window','tab','file','files','library',
    'art','edge','microsoft','windows','epub','architecture','accessibility','polish','identifier','identifiers','place',
    'monitor','monitors','dialog','dialogs','preference','preferences','default','defaults','document','documents','spine',
    'phrase','mouse','annotation','passage','underline','card','commentary','restart','restarts','speech','api','voice',
    'voices','speed','time','experience','edition','content','layout','spread','spreads','table','image','diagram','style',
    'link','footnote','popup','control','controls','setting','settings','progress','history','selection','context','copy',
  ]);

  function splitEnglishSyllables(word) {
    const w = word.toLowerCase();
    if (w.length <= 3) return [];
    const vowels = 'aeiouy';
    const isV = ch => vowels.includes(ch);
    const splits = [];
    let i = 0;

    // Find vowel nuclei
    const nuclei = [];
    while (i < w.length) {
      if (isV(w[i])) {
        const start = i;
        while (i < w.length && isV(w[i])) i++;
        nuclei.push({ start, end: i });
      } else {
        i++;
      }
    }

    // Ignore silent trailing 'e' when preceded by consonant and there's an earlier nucleus
    if (
      nuclei.length > 1 &&
      w.endsWith('e') &&
      !w.endsWith('le') &&
      nuclei[nuclei.length - 1].start === w.length - 1
    ) {
      nuclei.pop();
    }
    if (nuclei.length <= 1) return [];

    for (let k = 0; k < nuclei.length - 1; k++) {
      const cStart = nuclei[k].end;
      const cEnd = nuclei[k + 1].start;
      const cCount = cEnd - cStart;
      let splitAfter;
      if (cCount === 0) {
        splitAfter = cStart - 1;
      } else if (cCount === 1) {
        // V-CV split
        splitAfter = cStart - 1;
      } else {
        // VC-CV split (keep common digraphs together: ch, sh, th, ph, wh, tr, dr, br, cr, gr, pr, pl, cl, bl, st)
        const pair = w.slice(cEnd - 2, cEnd);
        if (['ch','sh','th','ph','wh','tr','dr','br','cr','gr','pr','pl','cl','bl','fl','gl','st','sp','ck'].includes(pair) && cCount === 2) {
          splitAfter = cStart - 1;
        } else {
          splitAfter = cStart;
        }
      }
      if (splitAfter >= 1 && splitAfter < w.length - 2) {
        if (splits.length === 0 || splitAfter > splits[splits.length - 1]) {
          splits.push(splitAfter);
        }
      }
    }
    return splits;
  }

  // Returns POS tag matching BookViewer: 1 = Noun, 2 = Adjective, 3 = Verb, 0 = other
  function classifyWordPOS(word, prevWord) {
    const w = word.toLowerCase();
    if (w.length <= 1 || STOP_WORDS.has(w)) return 0;

    if (COMMON_VERBS.has(w)) return 3;
    if (COMMON_ADJECTIVES.has(w)) return 2;
    if (COMMON_NOUNS.has(w)) return 1;

    // Context hints from preceding determiner/auxiliary
    const prev = (prevWord || '').toLowerCase();
    if (['to', 'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'did', 'does', 'do'].includes(prev)) {
      if (/(ize|ise|ate|ify|en|ing|ed)$/.test(w)) return 3;
    }

    // Morphological suffix heuristics
    if (/(tion|sion|ment|ness|ity|ance|ence|ship|ism|ist|ogy|graphy|ure|dom)$/.test(w)) return 1;
    if (/(ful|less|ous|ious|ive|able|ible|al|ial|ic|ical|ary|ory|ish|ant|ent)$/.test(w)) return 2;
    if (/(ize|ise|ify|ate)$/.test(w) && w.length >= 5) return 3;
    if (/(ing|ed)$/.test(w) && w.length >= 5) {
      if (['a', 'an', 'the', 'very', 'more', 'most'].includes(prev)) return 2;
      return 3;
    }

    // Capitalized mid-sentence word or word following article -> likely Noun
    if (['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'our', 'their', 'his', 'her'].includes(prev)) {
      return 1;
    }
    if (/^[A-Z][a-z]{2,}$/.test(word) && prev !== '') {
      return 1;
    }
    return 0;
  }

  function analyzeText(text, optionsJson) {
    const wo = [];
    const sy = [];
    const pos = [];
    const wantSyllables = !optionsJson || optionsJson.includes('Syllables') || optionsJson.includes('sy');
    const wantPos = !optionsJson || optionsJson.includes('PartsOfSpeech') || optionsJson.includes('pos') || !wantSyllables;

    const wordRe = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
    let m;
    let prevWord = '';
    while ((m = wordRe.exec(text)) !== null) {
      const token = m[0];
      const idx = wo.length;
      wo.push({ o: m.index, l: token.length });

      if (wantSyllables) {
        const splits = splitEnglishSyllables(token);
        if (splits.length > 0) {
          sy.push({ w: idx, s: splits });
        }
      }
      if (wantPos) {
        const tag = classifyWordPOS(token, prevWord);
        if (tag > 0) {
          pos.push({ w: idx, t: tag });
        }
      }
      // Reset sentence context after punctuation
      const afterChar = text[m.index + token.length] || '';
      prevWord = /[.!?;:\n]/.test(afterChar) ? '' : token;
    }

    return {
      wo,
      sy,
      pos,
      langSummary: [
        {
          id: 'en',
          support: {
            syllables: 200,
            partsOfSpeech: 200,
          },
        },
      ],
    };
  }

  return { analyzeText };
})();
