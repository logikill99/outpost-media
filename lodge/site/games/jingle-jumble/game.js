/*
 * Jingle Jumble - North Pole Lodge
 * An original word-unscramble game. Plain script, no dependencies.
 *
 * Rules in short: one 90 second clock for the whole run. Tap (or type) the
 * wooden blocks into the slots. A full row checks itself. A solved word is
 * worth 10 points a letter, plus a streak bonus for solving without hints,
 * plus a few seconds back on the clock. A hint places the next letter for 15
 * points off that word.
 */
(function () {
  'use strict';

  var SLUG = 'jingle-jumble';
  var KEY_MUTED = 'npl.muted';
  var KEY_TIER = 'npl.jumble.tier';
  var TIME_START = 90;
  var TIME_CAP = 99;
  var HINT_COST = 15;
  var SMAX = 76;

  var TIERS = {
    sprout: {
      name: 'Sprout', key: 'npl.jumble.best.sprout', min: 3, max: 5, phrases: false, give: true,
      ramp: [3, 3, 4, 4, 4, 4, 5, 4, 5, 5, 4, 5], late: [4, 5, 5], bonus: 5, bonusMin: 2, bonusStep: 6
    },
    evergreen: {
      name: 'Evergreen', key: 'npl.best.' + SLUG, min: 5, max: 7, phrases: false, give: false,
      ramp: [5, 5, 5, 6, 5, 6, 6, 6, 7, 6, 7, 7], late: [6, 7, 7], bonus: 5, bonusMin: 2, bonusStep: 5
    },
    blizzard: {
      name: 'Blizzard', key: 'npl.jumble.best.blizzard', min: 7, max: 10, phrases: true, give: false,
      ramp: [7, 7, 7, 8, 7, 8, 8, 9, 8, 9, 9, 10], late: [8, 9, 9, 10], bonus: 7, bonusMin: 3, bonusStep: 4
    }
  };
  var TIER_IDS = ['sprout', 'evergreen', 'blizzard'];

  /* ------------------------------------------------------------------ words
     "WORD=clue" separated by ";". A leading "+" marks a gentle opener, a
     leading "~" keeps a trickier word out of the Sprout level. */
  /*WORDS-START*/
  var WORD_DATA = [
    // 3 letters
    'ELF=Santa\'s helper;ICE=frozen water;JOY=a happy feeling;TOY=under the tree;HAT=something you wear;' +
    'BOW=on top of a present;FIR=a kind of tree;IVY=a green winter plant;PIE=sweet treat;NUT=a snack to crack;' +
    'HUG=a warm squeeze;EVE=the night before;HAM=holiday dinner;LOG=it goes on the fire;SKI=winter sport;' +
    'MUG=it holds your cocoa;RED=a holiday color;NAP=after the big dinner;OWL=a bird of the night;' +
    'FOX=animal in the snow;TEA=a warm drink;CAP=something you wear;TAG=it says who a gift is for;BOX=a gift comes in it',
    // 4 letters
    'SNOW=white and fluffy;SLED=ride it down a hill;STAR=top of the tree;BELL=it jingles;GIFT=under the tree;' +
    'TREE=decorate it;PINE=an evergreen tree;COAL=in a naughty stocking;COLD=winter weather;COZY=snug and warm;' +
    'WARM=how the fire feels;SOCK=something you wear;YULE=an old holiday word;NOEL=a holiday word;' +
    'CARD=send it in the mail;WISH=make one, close your eyes;LIST=Santa keeps a long one;FIRE=it crackles;' +
    'MILK=it goes with cookies;CAKE=sweet treat;MINT=a cool candy flavor;COAT=something you wear;' +
    'BOOT=something you wear;WOOL=sweaters are made of it;DEER=animal with antlers;BEAR=it sleeps all winter;' +
    'GLOW=what candles do;SING=what carolers do;SONG=carolers share one;HOME=where the family gathers;' +
    'NICE=the good list;GOLD=a shiny color;ROOF=where the sleigh lands;SACK=Santa carries it;BAKE=make cookies;' +
    'OVEN=in the kitchen;SOUP=warm in a bowl;MOON=in the night sky;HILL=sled down it;WRAP=cover up a gift;' +
    'GAME=family fun;SNUG=cozy and tucked in;DOLL=a toy to cuddle;DRUM=a toy you tap;BOOK=a gift to read;' +
    'LOVE=a warm feeling;HOPE=a holiday feeling;WIND=it blows the snow around;LAKE=skate on it when frozen',
    // 5 letters
    '+SANTA=jolly man in red;+ELVES=Santa\'s helpers;ANGEL=top of the tree;+CANDY=sweet treat;COCOA=a warm drink;' +
    'CAROL=a holiday song;FROST=ice on the window;GLOVE=something you wear;HOLLY=green leaves, red berries;' +
    '+MERRY=a happy word;+JOLLY=a happy word;PEACE=a holiday wish;~SLEET=icy rain;+SNOWY=winter weather;' +
    '+SUGAR=in the kitchen;+TREAT=a yummy surprise;ICING=on top of a cookie;SPICE=in the kitchen;' +
    '~CIDER=a warm apple drink;FEAST=a great big dinner;NORTH=the way to the Pole;IGLOO=a house made of ice;' +
    'BERRY=small and red, on the holly;~EMBER=glowing in the fire;FLAME=on top of a candle;~LODGE=a big cozy cabin;' +
    'CABIN=a little house in the woods;~ROBIN=a red-breasted bird;MOOSE=a big animal with antlers;' +
    'BEARD=on Santa\'s chin;~PARKA=something you wear;SCARF=something you wear;~QUILT=a warm blanket;' +
    '+TRAIN=a toy on a track;TEDDY=a bear to cuddle;+PARTY=a merry get-together;+MAGIC=a holiday feeling;' +
    'CHEER=holiday spirit;+HAPPY=a merry feeling;DREAM=you have one while asleep;+NIGHT=when Santa visits;' +
    '+WHITE=the color of snow;+GREEN=a holiday color;FLAKE=one tiny bit of snow;SLUSH=melting snow;' +
    'SKATE=glide across the ice;ROAST=holiday dinner;GRAVY=pour it on dinner;FUDGE=sweet treat;' +
    'PAPER=wrap a gift in it;CHIME=the sound of a bell;~CHOIR=a group of singers;FUZZY=like warm socks;' +
    '~GUEST=a holiday visitor;SHINY=like tinsel;~CHILL=a nip in the air;STORM=wild winter weather;' +
    '~POLAR=a kind of bear;SNACK=a little bite to eat;~PLAID=a pattern on a blanket;' +
    'CRUMB=what a cookie leaves behind;+SWEET=how candy tastes;+SMILE=a happy face;~BLAZE=a roaring fire',
    // 6 letters
    '+SLEIGH=Santa\'s ride;WREATH=it hangs on the front door;TINSEL=shiny, on the tree;+WINTER=the snowy season;' +
    'ICICLE=it hangs from the roof;+CANDLE=it flickers and glows;+LIGHTS=strung on the tree;' +
    'JINGLE=the sound of little bells;+COOKIE=sweet treat;GINGER=a spicy cookie flavor;SPRUCE=an evergreen tree;' +
    '+FAMILY=the people you love;GIVING=the spirit of the season;RIBBON=tied around a present;FREEZE=turn to ice;' +
    'FLURRY=a light snowfall;JACKET=something you wear;BEANIE=something you wear;ANTLER=on a reindeer\'s head;' +
    'NUTMEG=a holiday spice;TURKEY=holiday dinner;BUTTER=in the kitchen;BAKING=making cookies;TOFFEE=sweet treat;' +
    'BRIGHT=like a shining star;GOLDEN=a shiny color;SILVER=a shiny color;UNWRAP=open up a gift;' +
    'SECRET=shh, don\'t tell anyone;JOYFUL=full of happiness;SEASON=winter is one;ARCTIC=the far, far north;' +
    'WALRUS=tusks and whiskers;FOREST=where the pines grow;PILLOW=rest your sleepy head;' +
    'KETTLE=it whistles on the stove;DINNER=the big meal;TOASTY=warm and cozy;FLEECE=soft and warm;' +
    'SHOVEL=it clears the snow;SKIING=winter sport;HOCKEY=winter sport on ice;CHILLY=a little bit cold;' +
    'HELPER=every elf is one;LETTER=write one to Santa;PARCEL=a wrapped package;EGGNOG=a creamy holiday drink;' +
    'BASKET=full of goodies;CHERRY=a little red fruit;SNOOZE=a little nap;BUNDLE=a bunch tied together;' +
    'COUSIN=family who comes to visit',
    // 7 letters
    '+SNOWMAN=build one in the yard;+MITTENS=something you wear;CHIMNEY=Santa\'s way in;+PRESENT=under the tree;' +
    'GARLAND=draped on the tree;+SWEATER=something you wear;+PAJAMAS=wear them to bed;+BLANKET=snuggle under it;' +
    'PUDDING=sweet treat;ROOFTOP=where the sleigh lands;SPARKLE=what snow does in the sun;GLITTER=sparkly craft dust;' +
    '+PENGUIN=a bird in a tuxedo;VILLAGE=a small snowy town;COTTAGE=a small cozy house;' +
    'DESSERT=the sweet end of dinner;FLANNEL=soft pajama cloth;SKATING=gliding on ice;NAUGHTY=not on the nice list;' +
    'PACKAGE=it arrives all wrapped up;+HOLIDAY=a special day off;FESTIVE=full of holiday cheer;' +
    'TWINKLE=what stars do;LANTERN=a light you carry;+MORNING=when presents get opened;CRYSTAL=a snowflake is one;' +
    'FROSTED=covered in icing;SNOWING=look out the window!;WISHING=hoping with all your heart;CUDDLES=cozy hugs;' +
    'GLOWING=like the fireplace;WRAPPED=ready to go under the tree;SNUGGLE=get cozy on the couch;' +
    'BISCUIT=a crumbly baked treat;POPCORN=string it on the tree;ORANGES=fruit in a stocking toe;' +
    'WALNUTS=nuts to crack;CUPCAKE=a little frosted cake;PANCAKE=a warm breakfast treat;BONFIRE=a big outdoor fire;' +
    'GRANDMA=she gives the best hugs;WHISTLE=what the kettle does;' +
    'SNOW DAY=no school today!;YULE LOG=it burns in the fireplace;ICE RINK=where skaters glide;' +
    'TOY SHOP=full of things to play with;GIFT BOX=a present comes in it;FIR TREE=an evergreen;' +
    'SKI LIFT=a ride up the mountain;KNIT HAT=it keeps your ears warm',
    // 8 letters
    '+ORNAMENT=on the tree;+STOCKING=it hangs over the fireplace;+REINDEER=they pull the sleigh;' +
    '+WORKSHOP=where toys are made;TOYMAKER=an elf\'s job;+SNOWBALL=pack it and throw it;SLEDDING=winter fun on a hill;' +
    'TOBOGGAN=a long wooden sled;EARMUFFS=something you wear;SLIPPERS=cozy shoes for indoors;STUFFING=holiday dinner;' +
    'FIRESIDE=a cozy spot;FIREWOOD=stacked up for the fire;+DECEMBER=the last month;BLIZZARD=a wild snowstorm;' +
    'SNOWFALL=flakes coming down;WRAPPING=paper around a gift;CARDINAL=a bright red bird;CHESTNUT=a shiny brown nut;' +
    'CINNAMON=a holiday spice;CAROLERS=singers at the door;DECORATE=trim the tree;MIDNIGHT=twelve o\'clock at night;' +
    'SNOWSUIT=a puffy one-piece outfit;MOUNTAIN=a very tall snowy hill;SURPRISE=you never saw it coming;' +
    'THANKFUL=glad for what you have;TOGETHER=how families spend the day;SPRINKLE=tiny candy on a cookie;' +
    'GUMDROPS=chewy little candies;FROSTING=spread it on a cake;' +
    'HOT COCOA=a warm drink;PINE CONE=it falls from a tree;SNOW FORT=build it and hide inside;' +
    'GIFT WRAP=paper for presents;TOY TRAIN=it circles the tree;MUSIC BOX=wind it up and listen;' +
    'APPLE PIE=sweet treat;SNOW PLOW=it clears the road;HOT CIDER=a warm apple drink',
    // 9 letters
    '+SNOWFLAKE=no two are alike;+FIREPLACE=where the stockings hang;EVERGREEN=a tree that stays green;' +
    'MISTLETOE=hung up in a doorway;CRANBERRY=a tart red fruit;SNOWSHOES=for walking on deep snow;' +
    'SNOWBOARD=ride it down the mountain;SNOWSTORM=wild winter weather;HIBERNATE=what bears do all winter;' +
    '+CHRISTMAS=the big day in December;TRADITION=you do it every year;CELEBRATE=have a party;' +
    'FRUITCAKE=a very heavy dessert;STARLIGHT=a twinkle from far away;MOONLIGHT=a glow in the night sky;' +
    'FIRELIGHT=a warm flickering glow;SNOWDRIFT=a pile the wind made;' +
    'SNOW GLOBE=shake it and watch;SNOW ANGEL=lie down, wave your arms;CANDY CANE=a striped sweet treat;' +
    'NORTH POLE=Santa\'s address;ICE SKATES=boots with blades;POLAR BEAR=a big white animal;' +
    'TEDDY BEAR=a toy to cuddle;SNOW BOOTS=they keep your toes dry;WARM SOCKS=toasty toes;' +
    'PAPER STAR=a folded decoration;COOKIE JAR=where treats are kept;SNOW PANTS=puffy and waterproof;' +
    'COZY CABIN=a snug house in the woods',
    // 10 letters
    'GINGERSNAP=a spicy, crunchy cookie;SHORTBREAD=a buttery cookie;PEPPERMINT=a cool candy flavor;' +
    'DECORATION=it makes the house festive;SNOWMOBILE=a sled with an engine;' +
    'TREE TOPPER=the very last decoration;SLEIGH BELL=it jingles as you ride;WINTER COAT=zip it up before you go;' +
    'PAPER CHAIN=a homemade decoration;FUZZY SOCKS=soft on your feet;ICE FISHING=catching dinner in the cold;' +
    'SNOW SHOVEL=it clears the path;ROLLING PIN=in the kitchen;GIFT BASKET=full of goodies;PUMPKIN PIE=sweet treat;' +
    'MAPLE SYRUP=pour it on pancakes;HOLLY BERRY=small and red;COOKIE TRAY=hot from the oven'
  ];
  /*WORDS-END*/

  /* Scrambles are never allowed to show one of these (other real words that
     the same letters can spell), or anything containing a RUDE fragment. */
  /*AVOID-START*/
  var AVOID_DATA =
    'AE AER AGNEL AKRA ALCO ALEM ALME ALO ALTERN ANGLE ARDEB ARE ARED ARMED ARNI ART ASTOR ATE ATES ATRY ' +
    'ATTER BAIN BANI BARE BEAK BERM BETASK BINO BION BRAE BREAD BREME CALDEN CALOR CANK CAROTENOID CARPEL ' +
    'CASK CHIRO CILICE CINE CLARO CLOD COLA CORAL CORONADITE CRIED DAER DALI DAR DARE DE DEAR DEBAR DEFROST ' +
    'DEGU DENIERER DERE DERIC DERMA DIAL DICER DIER DIN DIRE DOGE DRAGMAN DREE EAT EATS EER EGMA ELD ENGOLD ' +
    'ENLIST ENOL EPIC ERA ERD ERE ERECTABLE ERNE ETA FERRITE FIT FLEAM FOO FORSET FOSTER GA GAMIC GAT GAUR ' +
    'GENAL GENRE GIN GITH GLEAN GLEN GNU GO GODE GOL GON GOOL GOWL GRANDAM GRANOSE GRITTLE GUAR GUDE GUM GUN ' +
    'HEMIC HERE HIRO HIS HYALOID HYMENIC HYOIDAL ICHOR INBREATHE INORB ITS KALE KEA KETA KIL LAGEN LANCED ' +
    'LEAK LEAM LEARNT LENO LETE LEU LEVO LIME LIMES LISTEN LOA LOCA LOD LOGO LOGOI LONE LOO LORA LOW LUE MA ' +
    'MAE MAGE MALE MANNONIC MAR MARE MEAL MELA MICHE MONO MORT NEER NEGER NEI NEVO NID NIG NIGGER NIT NOG ' +
    'OCREATED OPUS ORAL OWL OWN PA PAC PAN PAR PARE PAROL PEAR PEHO PENSTER PIEN PLACER POE PORAL PROAL RAD ' +
    'RAM RAME RAMED RANI RAPE RAPPE RAT RATE REA READ REAP REDE REE REED REET REIF RENEG RENTAL RESECT ' +
    'RESWEAT RETHAW RIANT RIDE RIE RIFE ROBBIN RUGA SART SATAN SATE SCREET SCUDDLE SEAT SEPIC SERPENT SETA ' +
    'SHI SHOPWORK SHUL SIGN SILENT SILT SIT SLETE SLIGHT SLIME SLIT SLIVER SMITTEN SNIG SNOG SORT SOWN STAKE ' +
    'STEAK STEEL STELE STOA STRA STREPEN STROM STUE SUET SUNG TA TAE TAIRN TAKE TAKINGS TANA TAO TARE TARIN ' +
    'TARS TATER TEAK TEAR TEART TEEL TEER TELE TERA TERNAL TETRA THA THAWER THIG THING THORN THRO TIN TOA TOO ' +
    'TRA TRAY TRESSED TRICHODE TRYPA TSAR TU TUN TWEE TWINER UGH UNBLED UNWARP UPO VARY VEE VELO VOE VOLE ' +
    'WARP WESTE WINKLET WITHE WO WOB WON WYSON YAPP YO YOT ZEAL';
  /*AVOID-END*/
  var RUDE = ['ASS', 'ARSE', 'TIT', 'SEX', 'BUM', 'POO', 'PEE', 'FART', 'DAMN', 'HELL', 'CRAP', 'PISS', 'SHIT',
    'FUC', 'FUK', 'DICK', 'COCK', 'CUNT', 'TWAT', 'WANK', 'SLUT', 'WHOR', 'NAZI', 'RAPE', 'ANUS', 'ANAL',
    'PORN', 'BOOB', 'KILL', 'HOE', 'FAG', 'NIG', 'NEGR', 'SUCK', 'BUTT', 'TURD', 'DIE', 'DEAD', 'SATAN',
    'DEVIL', 'GOD', 'PUBE', 'PRIC', 'KKK', 'CUM', 'JIZ', 'SPAZ', 'SNOT', 'BARF', 'PUKE', 'DRUG', 'BEER',
    'WINO', 'NUDE', 'NAKED', 'ORGY', 'GUN', 'ERECT'];

  var WORDS = [];
  var BY_LETTERS = Object.create(null);
  var AVOID = Object.create(null);

  (function parseWords() {
    var i, j, items, item, easy, tricky, eq, w, parts, s, e, t, id;
    for (i = 0; i < WORD_DATA.length; i++) {
      items = WORD_DATA[i].split(';');
      for (j = 0; j < items.length; j++) {
        item = items[j].trim();
        if (!item) { continue; }
        easy = item.charAt(0) === '+';
        tricky = item.charAt(0) === '~';
        if (easy || tricky) { item = item.slice(1); }
        eq = item.indexOf('=');
        if (eq < 1) { continue; }
        w = item.slice(0, eq).trim();
        parts = w.split(' ');
        s = parts.join('');
        if (BY_LETTERS[s]) { continue; }
        e = {
          w: w, s: s, n: s.length, clue: item.slice(eq + 1).trim(),
          groups: parts.map(function (p) { return p.length; }),
          phrase: parts.length > 1, easy: easy, tricky: tricky
        };
        WORDS.push(e);
        BY_LETTERS[s] = e;
      }
    }
    for (i = 0; i < TIER_IDS.length; i++) {
      id = TIER_IDS[i];
      t = TIERS[id];
      t.pool = {};
      for (j = 0; j < WORDS.length; j++) {
        e = WORDS[j];
        if (e.n < t.min || e.n > t.max) { continue; }
        if (e.phrase && !t.phrases) { continue; }
        if (id === 'sprout' && e.tricky) { continue; }
        (t.pool[e.n] = t.pool[e.n] || []).push(e);
      }
    }
    items = AVOID_DATA.split(' ');
    for (i = 0; i < items.length; i++) {
      if (items[i]) { AVOID[items[i]] = 1; }
    }
  })();

  /* ---------------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(n) { return Math.floor(Math.random() * n); }
  function pick(list) { return list[rnd(list.length)]; }

  function shuffleInPlace(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = rnd(i + 1);
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function lsGet(k) {
    try { return window.localStorage.getItem(k); } catch (err) { return null; }
  }

  function lsSet(k, v) {
    try { window.localStorage.setItem(k, String(v)); } catch (err) { /* private browsing: carry on */ }
  }

  function getBest(id) {
    var n = parseInt(lsGet(TIERS[id].key), 10);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function query(q) {
    try { return window.matchMedia ? window.matchMedia(q) : null; } catch (err) { return null; }
  }

  var motionQuery = query('(prefers-reduced-motion: reduce)');
  var wideQuery = query('(min-width: 700px) and (min-height: 560px)');
  function calm() { return !!(motionQuery && motionQuery.matches); }

  function isRude(s) {
    for (var i = 0; i < RUDE.length; i++) {
      if (s.indexOf(RUDE[i]) !== -1) { return true; }
    }
    return false;
  }

  /* ------------------------------------------------------------------ audio
     Tiny synthesized blips and chimes, made on demand after the first tap. */

  var muted = lsGet(KEY_MUTED) === '1';
  var audio = { ctx: null, out: null, noise: null, dead: false };

  function audioInit() {
    if (audio.ctx || audio.dead) { return; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { audio.dead = true; return; }
      audio.ctx = new AC();
      audio.out = audio.ctx.createGain();
      audio.out.gain.value = 0.55;
      audio.out.connect(audio.ctx.destination);
      var len = Math.floor(audio.ctx.sampleRate * 0.25);
      var buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) { data[i] = Math.random() * 2 - 1; }
      audio.noise = buf;
    } catch (err) {
      audio.dead = true;
      audio.ctx = null;
    }
  }

  function audioUnlock() {
    if (muted) { return; }
    audioInit();
    try {
      if (audio.ctx && audio.ctx.state === 'suspended') { audio.ctx.resume(); }
    } catch (err) { /* no sound, no problem */ }
  }

  function tone(freq, dur, type, vol, delay, slideTo) {
    var c = audio.ctx;
    var t = c.currentTime + (delay || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) { o.frequency.exponentialRampToValueAtTime(slideTo, t + dur); }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(audio.out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function hiss(dur, vol, delay, freq, q) {
    var c = audio.ctx;
    var t = c.currentTime + (delay || 0);
    var src = c.createBufferSource();
    var f = c.createBiquadFilter();
    var g = c.createGain();
    src.buffer = audio.noise;
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q || 1;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(audio.out);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function sound(fn) {
    if (muted || !audio.ctx || audio.ctx.state === 'closed') { return; }
    try {
      if (audio.ctx.state !== 'running' && audio.ctx.resume) { audio.ctx.resume(); }
      fn();
    } catch (err) { /* never let a blip break the game */ }
  }

  var sfx = {
    place: function (i) {
      sound(function () {
        tone(360 + i * 26, 0.07, 'triangle', 0.3, 0, 190);
        hiss(0.03, 0.12, 0, 2200, 1.2);
      });
    },
    back: function () {
      sound(function () {
        tone(250, 0.07, 'triangle', 0.24, 0, 150);
        hiss(0.03, 0.08, 0, 1400, 1.2);
      });
    },
    shuffle: function () {
      sound(function () {
        for (var i = 0; i < 5; i++) {
          tone(260 + rnd(260), 0.05, 'triangle', 0.16, i * 0.035, 170);
          hiss(0.025, 0.07, i * 0.035, 1800 + rnd(900), 1.5);
        }
      });
    },
    nope: function () {
      sound(function () { tone(170, 0.09, 'sine', 0.22, 0, 120); });
    },
    wrong: function () {
      sound(function () {
        tone(233, 0.13, 'sine', 0.26, 0, 208);
        tone(175, 0.2, 'sine', 0.26, 0.13, 150);
      });
    },
    win: function (streak) {
      sound(function () {
        var lift = 1 + Math.min(streak, 8) * 0.035;
        var notes = [784, 1047, 1397];
        for (var i = 0; i < 3; i++) {
          tone(notes[i] * lift, 0.42, 'sine', 0.2, i * 0.075);
          tone(notes[i] * lift * 2.76, 0.2, 'sine', 0.045, i * 0.075);
        }
        hiss(0.09, 0.05, 0.02, 7200, 3);
        hiss(0.09, 0.05, 0.13, 8200, 3);
        hiss(0.16, 0.05, 0.24, 7600, 3);
      });
    },
    hint: function () {
      sound(function () {
        tone(659, 0.3, 'sine', 0.2);
        tone(1318, 0.22, 'sine', 0.07, 0.02);
      });
    },
    tick: function (last) {
      sound(function () { tone(last ? 1250 : 990, 0.04, 'square', 0.06); });
    },
    start: function () {
      sound(function () {
        tone(392, 0.12, 'triangle', 0.2, 0, 587);
        hiss(0.1, 0.04, 0.05, 7600, 3);
      });
    },
    over: function () {
      sound(function () {
        tone(587, 0.3, 'sine', 0.22, 0);
        tone(440, 0.34, 'sine', 0.22, 0.2);
        tone(330, 0.6, 'sine', 0.22, 0.42);
      });
    },
    best: function () {
      sound(function () {
        var n = [880, 1175, 1568, 1319, 1760];
        for (var i = 0; i < n.length; i++) {
          tone(n[i], 0.3, 'sine', 0.16, 0.5 + i * 0.07);
          hiss(0.06, 0.04, 0.5 + i * 0.07, 7800, 3);
        }
      });
    }
  };

  /* -------------------------------------------------------------- DOM refs */

  var el = {};
  var ids = ['jj', 'jjBar', 'jjPauseBtn', 'jjScoreBox', 'jjScore', 'jjStreak', 'jjStreakN', 'jjClock', 'jjTime',
    'jjMeter', 'jjSound', 'jjPlay', 'jjBoard', 'jjSlots', 'jjHyph', 'jjClue', 'jjJot', 'jjBubble', 'jjBubbleTag',
    'jjBubbleText', 'jjCabin', 'jjShelf0', 'jjShelf1', 'jjTiles', 'jjActions', 'jjShuffle', 'jjClear', 'jjHint', 'jjTitle',
    'jjKeys', 'jjPlayBtn', 'jjBest', 'jjBackLink', 'jjPause', 'jjResume', 'jjRestart', 'jjQuit', 'jjOver',
    'jjOverJot', 'jjOverTitle', 'jjRank', 'jjFinal', 'jjNewBest', 'jjOverBest', 'jjStWords', 'jjStStreak',
    'jjStHints', 'jjMissed', 'jjAgain', 'jjLevels', 'jjFx', 'jjLive'];
  for (var q = 0; q < ids.length; q++) { el[ids[q]] = $(ids[q]); }
  var root = el.jj;
  if (!root) { return; }

  var JOT_SVG =
    '<svg class="jot" viewBox="6 7 52 53" aria-hidden="true" focusable="false"><g class="jot-b">' +
    '<path d="M26.500 15a5.500 5.500 0 0 1 11 0" fill="none" stroke="#c9962a" stroke-width="3" stroke-linecap="round"/>' +
    '<circle cx="32" cy="38" r="21" fill="#f2c14e"/>' +
    '<path d="M32 17a21 21 0 0 1 0 42c8.500-5 12.500-12 12.500-21S40.500 22 32 17z" fill="#c9962a" opacity=".5"/>' +
    '<path d="M17 31c1-6 5-10.500 10.500-12.500" fill="none" stroke="#fff6d8" stroke-width="3" stroke-linecap="round" opacity=".85"/>' +
    '<circle cx="20.500" cy="42" r="3.600" fill="#c41e3a" opacity=".3"/><circle cx="43.500" cy="42" r="3.600" fill="#c41e3a" opacity=".3"/>' +
    '<g class="jot-eyes"><ellipse cx="25.500" cy="36" rx="2.600" ry="3.500" fill="#4a2c1a"/><ellipse cx="38.500" cy="36" rx="2.600" ry="3.500" fill="#4a2c1a"/>' +
    '<circle cx="26.400" cy="34.700" r="1" fill="#fff"/><circle cx="39.400" cy="34.700" r="1" fill="#fff"/></g>' +
    '<g class="jot-shut" fill="none" stroke="#4a2c1a" stroke-width="2.200" stroke-linecap="round"><path d="M22.800 36.500q2.700 2.200 5.400 0"/><path d="M35.800 36.500q2.700 2.200 5.400 0"/></g>' +
    '<g class="jot-glad" fill="none" stroke="#4a2c1a" stroke-width="2.400" stroke-linecap="round"><path d="M22.800 37q2.700-3.600 5.400 0"/><path d="M35.800 37q2.700-3.600 5.400 0"/></g>' +
    '<g class="jot-smile"><path d="M22 45q10 8.500 20 0" fill="none" stroke="#4a2c1a" stroke-width="2.800" stroke-linecap="round"/>' +
    '<circle cx="22" cy="45" r="2.200" fill="#4a2c1a"/><circle cx="42" cy="45" r="2.200" fill="#4a2c1a"/></g>' +
    '<path class="jot-oops" d="M24 47.500q4-3.600 8 0t8 0" fill="none" stroke="#4a2c1a" stroke-width="2.800" stroke-linecap="round"/>' +
    '<path d="M32 17l-9.500-5.600c-1.700-1-3.100.2-3.100 1.900v7.400c0 1.700 1.400 2.900 3.100 1.900z" fill="#c41e3a"/>' +
    '<path d="M32 17l9.500-5.600c1.700-1 3.100.2 3.100 1.900v7.400c0 1.700-1.400 2.900-3.100 1.900z" fill="#c41e3a"/>' +
    '<circle cx="32" cy="17" r="3.400" fill="#8f1329"/></g></svg>';

  (function drawJots() {
    var spots = root.querySelectorAll('[data-jot]');
    for (var i = 0; i < spots.length; i++) { spots[i].innerHTML = JOT_SVG; }
  })();

  /* ------------------------------------------------------------------ state */

  var state = 'title';
  var tierId = 'evergreen';
  var score = 0;
  var streak = 0;
  var bestStreak = 0;
  var solved = 0;
  var hintsUsed = 0;
  var wordIdx = 0;
  var timeLeft = TIME_START;
  var clockHold = false;
  var busy = false;
  var used = Object.create(null);
  var recent = [];
  var cur = null;
  var lastClue = '';
  var lastQuip = '';
  var timers = [];
  var sayToken = 0;
  var moodToken = 0;
  var wrongToken = 0;
  var zTop = 10;
  var shownSecs = -1;
  var shownFrac = -1;
  var overAt = 0;
  var L = { ss: 56, k: 1, ox: 0, oy: 0, popX: 0, popY: 0 };

  (function restoreTier() {
    var saved = lsGet(KEY_TIER);
    if (saved && TIERS[saved]) { tierId = saved; }
  })();

  function after(ms, fn) {
    timers.push({ t: ms, fn: fn });
  }

  function now() {
    return window.performance && window.performance.now ? window.performance.now() : Date.now();
  }

  function announce(text) {
    el.jjLive.textContent = text;
  }

  /* -------------------------------------------------------------- particles */

  var FXN = 160;
  var fxX = new Float32Array(FXN);
  var fxY = new Float32Array(FXN);
  var fxVX = new Float32Array(FXN);
  var fxVY = new Float32Array(FXN);
  var fxLife = new Float32Array(FXN);
  var fxTtl = new Float32Array(FXN);
  var fxSize = new Float32Array(FXN);
  var fxRot = new Float32Array(FXN);
  var fxVR = new Float32Array(FXN);
  var fxCol = new Uint8Array(FXN);
  var fxKind = new Uint8Array(FXN);
  var fxCount = 0;
  var fxDirty = false;
  var fxCtx = null;
  var fxDpr = 1;
  var FX_COLORS = ['#f2c14e', '#f8f5ee', '#c41e3a', '#2a9d6f', '#f08a3c', '#ffe9a3'];

  try { fxCtx = el.jjFx.getContext('2d'); } catch (err) { fxCtx = null; }

  function burst(x, y, count, power) {
    if (!fxCtx || calm()) { return; }
    for (var i = 0; i < count && fxCount < FXN; i++) {
      var k = fxCount++;
      var a = Math.random() * 6.2832;
      var sp = power * (0.3 + Math.random() * 0.7);
      fxX[k] = x;
      fxY[k] = y;
      fxVX[k] = Math.cos(a) * sp;
      fxVY[k] = Math.sin(a) * sp - power * 0.55;
      fxTtl[k] = fxLife[k] = 520 + Math.random() * 520;
      fxSize[k] = 3 + Math.random() * 4.5;
      fxRot[k] = Math.random() * 6.2832;
      fxVR[k] = (Math.random() - 0.5) * 0.014;
      fxCol[k] = rnd(FX_COLORS.length);
      fxKind[k] = rnd(3);
    }
    ensureLoop();
  }

  function fxStep(dt) {
    var i = 0;
    while (i < fxCount) {
      fxLife[i] -= dt;
      if (fxLife[i] <= 0) {
        var l = --fxCount;
        fxX[i] = fxX[l]; fxY[i] = fxY[l]; fxVX[i] = fxVX[l]; fxVY[i] = fxVY[l];
        fxLife[i] = fxLife[l]; fxTtl[i] = fxTtl[l]; fxSize[i] = fxSize[l];
        fxRot[i] = fxRot[l]; fxVR[i] = fxVR[l]; fxCol[i] = fxCol[l]; fxKind[i] = fxKind[l];
        continue;
      }
      fxVY[i] += 0.0011 * dt;
      fxX[i] += fxVX[i] * dt;
      fxY[i] += fxVY[i] * dt;
      fxRot[i] += fxVR[i] * dt;
      i++;
    }
  }

  function fxClear() {
    if (!fxCtx) { return; }
    fxCtx.setTransform(1, 0, 0, 1, 0, 0);
    fxCtx.clearRect(0, 0, el.jjFx.width, el.jjFx.height);
  }

  function fxDraw() {
    if (!fxCtx) { return; }
    var c = fxCtx;
    var d = fxDpr;
    fxClear();
    for (var i = 0; i < fxCount; i++) {
      var z = fxSize[i];
      var cs = Math.cos(fxRot[i]) * d;
      var sn = Math.sin(fxRot[i]) * d;
      c.globalAlpha = Math.min(1, fxLife[i] / (fxTtl[i] * 0.45));
      c.fillStyle = FX_COLORS[fxCol[i]];
      c.setTransform(cs, sn, -sn, cs, fxX[i] * d, fxY[i] * d);
      if (fxKind[i] === 0) {
        c.fillRect(-z * 0.5, -z * 0.5, z, z);
      } else if (fxKind[i] === 1) {
        c.beginPath();
        c.moveTo(0, -z);
        c.lineTo(z * 0.28, -z * 0.28);
        c.lineTo(z, 0);
        c.lineTo(z * 0.28, z * 0.28);
        c.lineTo(0, z);
        c.lineTo(-z * 0.28, z * 0.28);
        c.lineTo(-z, 0);
        c.lineTo(-z * 0.28, -z * 0.28);
        c.closePath();
        c.fill();
      } else {
        c.beginPath();
        c.arc(0, 0, z * 0.5, 0, 6.2832);
        c.fill();
      }
    }
    c.globalAlpha = 1;
    fxDirty = true;
  }

  function fxResize() {
    var w = root.clientWidth;
    var h = root.clientHeight;
    if (!w || !h) { return; }
    fxDpr = Math.min(2, window.devicePixelRatio || 1);
    var cw = Math.round(w * fxDpr);
    var ch = Math.round(h * fxDpr);
    if (el.jjFx.width !== cw || el.jjFx.height !== ch) {
      el.jjFx.width = cw;
      el.jjFx.height = ch;
    }
  }

  /* -------------------------------------------------------------- game loop */

  var rafId = 0;
  var lastTs = 0;

  function ensureLoop() {
    if (rafId || document.hidden) { return; }
    if (state !== 'playing' && fxCount === 0) { return; }
    lastTs = 0;
    rafId = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function frame(ts) {
    rafId = 0;
    var dt = lastTs ? ts - lastTs : 16;
    lastTs = ts;
    if (dt > 50) { dt = 50; } else if (dt < 0) { dt = 0; }

    if (state === 'playing') { tick(dt); }

    if (fxCount > 0) {
      fxStep(dt);
      fxDraw();
    } else if (fxDirty) {
      fxClear();
      fxDirty = false;
    }

    if ((state === 'playing' || fxCount > 0) && !document.hidden) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function tick(dt) {
    for (var i = timers.length - 1; i >= 0; i--) {
      var t = timers[i];
      if (!t) { continue; }
      t.t -= dt;
      if (t.t <= 0) {
        timers.splice(i, 1);
        t.fn();
        if (state !== 'playing') { return; }
      }
    }
    if (!clockHold) {
      timeLeft -= dt / 1000;
      if (cur && !busy) {
        cur.idle += dt;
        if (!cur.nudged && cur.idle > 16000) {
          cur.nudged = true;
          nudgeHint();
        }
      }
      if (timeLeft <= 0) {
        timeLeft = 0;
        renderClock(true);
        endGame(false);
        return;
      }
    }
    renderClock(false);
  }

  /* -------------------------------------------------------------------- HUD */

  function fmtTime(secs) {
    var m = Math.floor(secs / 60);
    var s = secs % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function renderClock(force) {
    var secs = Math.max(0, Math.ceil(timeLeft));
    if (secs !== shownSecs || force) {
      var wasShown = shownSecs;
      shownSecs = secs;
      el.jjTime.textContent = fmtTime(secs);
      var low = secs <= 10;
      el.jjClock.classList.toggle('is-low', low);
      if (low && secs > 0 && !force && secs < wasShown) { sfx.tick(secs <= 3); }
    }
    var frac = clamp(timeLeft / TIME_START, 0, 1);
    if (force || Math.abs(frac - shownFrac) > 0.002) {
      shownFrac = frac;
      el.jjMeter.style.transform = 'translate3d(' + (-(1 - frac) * 100).toFixed(2) + '%,0,0)';
    }
  }

  function rePop(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }

  function renderScore(pop) {
    el.jjScore.textContent = String(score);
    if (pop) { rePop(el.jjScoreBox, 'is-pop'); }
  }

  function renderStreak(pop) {
    var show = streak >= 2;
    el.jjStreak.hidden = !show;
    if (show) {
      el.jjStreakN.textContent = 'x' + streak;
      el.jjStreak.setAttribute('aria-label', streak + ' in a row without hints');
      if (pop) { rePop(el.jjStreak, 'is-pop'); }
    }
  }

  function popup(parent, x, y, main, sub, cls) {
    var p = document.createElement('div');
    p.className = 'jj-popup' + (cls ? ' ' + cls : '');
    p.style.left = Math.round(x) + 'px';
    p.style.top = Math.round(y) + 'px';
    p.textContent = main;
    if (sub) {
      var sm = document.createElement('small');
      sm.textContent = sub;
      p.appendChild(sm);
    }
    p.addEventListener('animationend', function () {
      if (p.parentNode) { p.parentNode.removeChild(p); }
    });
    parent.appendChild(p);
    window.setTimeout(function () {
      if (p.parentNode) { p.parentNode.removeChild(p); }
    }, 1600);
  }

  function timePop(secs) {
    var old = el.jjClock.querySelector('.jj-plus');
    if (old) { el.jjClock.removeChild(old); }
    var p = document.createElement('span');
    p.className = 'jj-plus';
    p.textContent = '+' + secs + 's';
    p.addEventListener('animationend', function () {
      if (p.parentNode) { p.parentNode.removeChild(p); }
    });
    el.jjClock.appendChild(p);
  }

  /* -------------------------------------------------------- Jot and his bubble */

  function showClue() {
    sayToken++;
    el.jjBubbleTag.hidden = false;
    el.jjBubbleText.textContent = cur ? cur.e.clue : '';
    el.jjBubble.classList.remove('is-say');
  }

  function say(text, ms) {
    var tk = ++sayToken;
    el.jjBubbleTag.hidden = true;
    el.jjBubbleText.textContent = text;
    rePop(el.jjBubble, 'is-say');
    if (ms) {
      after(ms, function () {
        if (tk === sayToken && cur) { showClue(); }
      });
    }
  }

  function mood(name, ms) {
    var tk = ++moodToken;
    el.jjJot.classList.remove('is-happy', 'is-oops');
    if (name) {
      void el.jjJot.offsetWidth;
      el.jjJot.classList.add(name);
      after(ms || 900, function () {
        if (tk === moodToken) { el.jjJot.classList.remove('is-happy', 'is-oops'); }
      });
    }
  }

  var QUIPS = ['Tree-mendous!', 'Snow problem!', 'Elf-cellent!', 'Sleigh-worthy!', 'Unbe-wreath-able!',
    'Cool as ice!', 'Nicely unwrapped!', 'Jingle-tastic!', 'That\'s the spirit!', 'Bright idea!',
    'Smooth as cocoa!', 'Yule be famous!', 'Mitten accomplished!', 'Fir real? Wow!'];
  var OOPS = ['Not quite. Try again!', 'So close! Swap a couple.', 'Hmm, not that one.', 'Almost! Mix it up.'];

  function quip(list) {
    var q1 = pick(list);
    if (q1 === lastQuip) { q1 = pick(list); }
    lastQuip = q1;
    return q1;
  }

  /* ------------------------------------------------------------ word picking */

  function pickWord() {
    var t = TIERS[tierId];
    var want = wordIdx < t.ramp.length ? t.ramp[wordIdx] : pick(t.late);
    var span = t.max - t.min;
    for (var d = 0; d <= span; d++) {
      var lens = d === 0 ? [want] : [want - d, want + d];
      for (var k = 0; k < lens.length; k++) {
        var pool = t.pool[lens[k]];
        if (!pool) { continue; }
        var cands = pool.filter(function (e) { return !used[e.s]; });
        if (!cands.length) { continue; }
        var sub;
        if (wordIdx < 2) {
          sub = cands.filter(function (e) { return e.easy; });
          if (sub.length) { cands = sub; }
        }
        sub = cands.filter(function (e) { return recent.indexOf(e.s) === -1; });
        if (sub.length) { cands = sub; }
        sub = cands.filter(function (e) { return e.clue !== lastClue; });
        if (sub.length) { cands = sub; }
        return pick(cands);
      }
    }
    return null;
  }

  /* Returns a tray order for the given letters: never the answer itself, never
     another word from the list, never anything rude, and properly mixed up. */
  function scrambleOrder(chars, prefix) {
    var n = chars.length;
    var answer = chars.join('');
    var idx = [];
    var fallback = null;
    var i;
    for (i = 0; i < n; i++) { idx.push(i); }
    for (var tries = 0; tries < 260; tries++) {
      shuffleInPlace(idx);
      var s = '';
      var fixed = 0;
      for (i = 0; i < n; i++) {
        s += chars[idx[i]];
        if (chars[idx[i]] === chars[i]) { fixed++; }
      }
      if (s === answer) { continue; }
      if (!fallback) { fallback = idx.slice(); }
      if (tries < 220 && (isRude(s) || isRude(prefix + s))) { continue; }
      if (tries < 180 && (BY_LETTERS[s] || BY_LETTERS[prefix + s] || AVOID[s] || AVOID[prefix + s])) { continue; }
      if (tries < 120 && n >= 4) {
        if (fixed > Math.floor(n / 3)) { continue; }
        if (n >= 5 && !prefix && chars[idx[0]] === chars[0]) { continue; }
      }
      return idx.slice();
    }
    return fallback || idx;
  }

  /* -------------------------------------------------------------- the board */

  function buildWord(e) {
    var tier = TIERS[tierId];
    var n = e.n;
    var i;

    el.jjTiles.textContent = '';
    el.jjSlots.textContent = '';
    var strays = el.jjBoard.querySelectorAll('.jj-popup');
    for (i = 0; i < strays.length; i++) { el.jjBoard.removeChild(strays[i]); }
    zTop = 10;

    cur = {
      e: e, n: n, slots: [], slotEls: [], tiles: [], cells: 0, value: n * 10, hints: 0,
      idle: 0, nudged: false, slotPos: [], cellPos: []
    };

    for (i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'jj-slot';
      el.jjSlots.appendChild(d);
      cur.slotEls.push(d);
      cur.slots.push(null);
      cur.slotPos.push({ x: 0, y: 0 });
    }

    var movable = [];
    for (i = 0; i < n; i++) {
      var t = { ch: e.s.charAt(i), slot: -1, cell: -1, locked: false, el: null, face: null };
      if (tier.give && i === 0) {
        t.locked = true;
        t.slot = 0;
        cur.slots[0] = t;
      } else {
        movable.push(t);
      }
      cur.tiles.push(t);
    }

    var chars = movable.map(function (m) { return m.ch; });
    var order = scrambleOrder(chars, tier.give ? e.s.charAt(0) : '');
    cur.cells = movable.length;
    for (i = 0; i < order.length; i++) {
      movable[order[i]].cell = i;
      cur.cellPos.push({ x: 0, y: 0 });
    }

    // Blocks go into the page in tray order, so tab order never spells the answer.
    var inDom = cur.tiles.filter(function (m) { return m.locked; })
      .concat(movable.slice().sort(function (a, b) { return a.cell - b.cell; }));
    var inks = shuffleInPlace([0, 1, 2, 3]);
    for (i = 0; i < inDom.length; i++) {
      var tile = inDom[i];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'jj-tile is-in' + (tile.locked ? ' is-locked is-placed' : '');
      b.style.setProperty('--i', String(i));
      b.setAttribute('data-ink', String(inks[i % 4]));
      var f = document.createElement('span');
      f.className = 'jj-tile__face';
      f.textContent = tile.ch;
      b.appendChild(f);
      b.__tile = tile;
      tile.el = b;
      tile.face = f;
      labelTile(tile);
      el.jjTiles.appendChild(b);
    }
  }

  function labelTile(t) {
    var text;
    if (t.locked) {
      text = t.ch + ', fixed in slot ' + (t.slot + 1);
      t.el.setAttribute('aria-disabled', 'true');
    } else if (t.slot >= 0) {
      text = t.ch + ', in slot ' + (t.slot + 1) + '. Press to take it back';
    } else {
      text = t.ch + ', in the tray. Press to place it';
    }
    t.el.setAttribute('aria-label', text);
  }

  function moveTile(t, lift) {
    var p = t.slot >= 0 ? cur.slotPos[t.slot] : cur.cellPos[t.cell];
    if (lift) { t.el.style.zIndex = String(++zTop); }
    t.el.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0)' +
      (t.slot >= 0 && L.k < 0.999 ? ' scale(' + L.k.toFixed(4) + ')' : '');
    t.el.classList.toggle('is-placed', t.slot >= 0);
    labelTile(t);
  }

  function firstFreeSlot() {
    for (var i = 0; i < cur.n; i++) {
      if (!cur.slots[i]) { return i; }
    }
    return -1;
  }

  function markSlots() {
    var next = firstFreeSlot();
    for (var i = 0; i < cur.n; i++) {
      cur.slotEls[i].classList.toggle('is-next', i === next);
    }
  }

  /* Layout. Blocks on the shelf are as big as thumbs deserve; slots may be a
     little smaller so a whole word stays on one line where it can. */

  function gapFor(s) { return clamp(Math.round(s * 0.1), 3, 7); }

  function slotRowW(s, cols, wordGap, hy) {
    var g = gapFor(s);
    return cols * s + (cols - 1) * g + (wordGap ? Math.round(s * 0.4) : 0) + (hy ? g + Math.round(s * 0.3) : 0);
  }

  function trayRowW(s, cols) {
    return cols * s + (cols - 1) * gapFor(s) + Math.round(s * 0.5);
  }

  function slotsHeight(s, rows) { return rows * s + (rows - 1) * (gapFor(s) + 4); }
  function shelfPad(s) { return Math.round(s * 0.1) + 13; }
  function trayHeight(s, rows) { return rows * (s + shelfPad(s)) + (rows - 1) * 6; }

  function layout(instant) {
    if (!cur || el.jjPlay.hidden) { return; }
    var W = el.jjBoard.clientWidth;
    var H = el.jjBoard.clientHeight;
    if (W < 60 || H < 60) { return; }

    var n = cur.n;
    var m = cur.cells;
    var groups = cur.e.groups;
    var two = groups.length === 2;
    var availW = W - 20;
    var clueKey = H < 250 ? 'xs' : (H < 380 ? 's' : (H < 520 ? 'm' : 'l'));
    var clueH = clueKey === 'xs' ? 40 : (clueKey === 's' ? 50 : (clueKey === 'm' ? 64 : 84));
    var jot = clueKey === 'xs' ? 36 : (clueKey === 's' ? 46 : (clueKey === 'm' ? 58 : 76));
    // Tablets held upright have room for much bigger blocks on two shelves.
    var roomy = W >= 700 && H >= 760;
    var smax = roomy ? 104 : (W >= 900 && H >= 480 ? 92 : SMAX);
    var capT = roomy ? 96 : 64;
    var capS = roomy ? 76 : 56;
    var oneShelf = roomy ? 10 : 3;
    var MINGAP = 8;
    var best = null;

    var slotOpts = n >= 6 ? [1, 2] : [1];
    var trayOpts = m >= 5 ? [1, 2] : [1];
    for (var a = 0; a < slotOpts.length; a++) {
      for (var b = 0; b < trayOpts.length; b++) {
        var rs = slotOpts[a];
        var rt = trayOpts[b];
        var cols = rs === 1 ? n : (two ? Math.max(groups[0], groups[1]) : Math.ceil(n / 2));
        var hy = rs === 2 && !two;
        var tcols = rt === 1 ? m : Math.ceil(m / 2);
        var ss = smax;
        var st = smax;
        while (ss > 24 && slotRowW(ss, cols, rs === 1 && two, hy) > availW) { ss--; }
        while (st > 24 && trayRowW(st, tcols) > availW) { st--; }
        while (slotsHeight(ss, rs) + clueH + trayHeight(st, rt) + MINGAP * 2 > H && (ss > 24 || st > 24)) {
          // Squeezed for height: the slots give way first so the shelf blocks stay thumb-sized.
          if (ss > 24 && ss > st * 0.8) { ss--; } else if (st > 24) { st--; } else { ss--; }
        }
        if (ss > st) { ss = st; }
        var rank = Math.min(st, capT) + Math.min(ss, capS) * 0.5 +
          (rs === 1 && ss >= 44 ? 14 : 0) + (rt === 1 ? oneShelf : 0) -
          (ss < 40 ? (40 - ss) * 2 : 0) - (st < 44 ? (44 - st) * 2 : 0);
        if (!best || rank > best.rank) {
          best = { rank: rank, ss: ss, st: st, rs: rs, rt: rt, hy: hy };
        }
      }
    }

    var S = best.ss;
    var T = best.st;
    var G = gapFor(S);
    var GT = gapFor(T);
    var slotRowGap = G + 4;
    var pad = shelfPad(T);
    var slotsH = slotsHeight(S, best.rs);
    var trayH = trayHeight(T, best.rt);
    var spare = Math.max(0, H - (slotsH + clueH + trayH + MINGAP * 2));
    // With room to spare, a little cabin sits in a band under the shelf.
    var cabinH = wideQuery && wideQuery.matches ? 110 : 90;
    var cabin = spare >= cabinH + 70;
    var bottomPad = cabin ? cabinH + 8 : Math.min(spare * 0.14, 30);
    var topPad = Math.min((spare - bottomPad) * 0.25, 90);
    var rest = spare - bottomPad - topPad;
    var gapA = MINGAP + Math.min(rest * 0.45, 64);
    var gapB = MINGAP + Math.min(rest * 0.55, 76);
    var slack = H - (topPad + slotsH + gapA + clueH + gapB + trayH + bottomPad);
    topPad += slack * 0.6;
    el.jjCabin.style.display = cabin ? 'block' : 'none';

    L.ss = S;
    L.k = S / T;
    el.jjBoard.style.setProperty('--s', T + 'px');
    el.jjBoard.style.setProperty('--ss', S + 'px');
    el.jjBoard.setAttribute('data-clue', clueKey);
    el.jjClue.style.setProperty('--jot', jot + 'px');

    // Slots
    var i, x, y, cnt, rowW, from, to;
    var extra = best.rs === 1 && two ? Math.round(S * 0.4) : 0;
    var hyW = Math.round(S * 0.3);
    y = topPad;
    el.jjHyph.hidden = !best.hy;
    for (var r = 0; r < best.rs; r++) {
      if (best.rs === 1) {
        from = 0; to = n;
      } else if (two) {
        from = r === 0 ? 0 : groups[0];
        to = r === 0 ? groups[0] : n;
      } else {
        from = r === 0 ? 0 : Math.ceil(n / 2);
        to = r === 0 ? Math.ceil(n / 2) : n;
      }
      cnt = to - from;
      rowW = cnt * S + (cnt - 1) * G + extra;
      if (best.hy) {
        // A wrapped word: both rows start at the same left edge, like text.
        cnt = Math.ceil(n / 2);
        rowW = cnt * S + (cnt - 1) * G + G + hyW;
      }
      x = Math.round((W - rowW) / 2);
      for (i = from; i < to; i++) {
        cur.slotPos[i].x = x;
        cur.slotPos[i].y = Math.round(y);
        cur.slotEls[i].style.left = x + 'px';
        cur.slotEls[i].style.top = Math.round(y) + 'px';
        x += S + G;
        if (extra && i === groups[0] - 1) { x += extra; }
      }
      if (best.hy && r === 0) {
        el.jjHyph.style.left = (x + Math.round((hyW - S * 0.26) / 2)) + 'px';
        el.jjHyph.style.top = Math.round(y + S / 2 - 2) + 'px';
      }
      y += S + slotRowGap;
    }
    // Clue row
    var clueY = topPad + slotsH + gapA;
    // The points pop up above the word when there is sky to spare. On tight
    // boards they rise from the shelf instead, which is empty after a solve.
    L.popX = W / 2;
    L.popY = topPad >= 84 ? topPad - 46 : Math.round(clueY + clueH + gapB + T * 0.5);
    // Solved blocks hop only as high as the gap above them allows.
    var hop = Math.min(S * 0.36, Math.max(8, topPad + 4));
    el.jjBoard.style.setProperty('--hop', (hop / (S / T)).toFixed(1) + 'px');
    el.jjClue.style.top = Math.round(clueY) + 'px';
    el.jjClue.style.height = clueH + 'px';

    // Tray and its shelves
    y = clueY + clueH + gapB;
    var c0 = best.rt === 1 ? m : Math.ceil(m / 2);
    var cell = 0;
    for (var tr = 0; tr < 2; tr++) {
      var shelfEl = tr === 0 ? el.jjShelf0 : el.jjShelf1;
      if (tr >= best.rt) {
        shelfEl.hidden = true;
        continue;
      }
      cnt = tr === 0 ? c0 : m - c0;
      rowW = cnt * T + (cnt - 1) * GT;
      x = Math.round((W - rowW) / 2);
      shelfEl.hidden = false;
      shelfEl.style.left = Math.round(x - T * 0.25) + 'px';
      shelfEl.style.width = Math.round(rowW + T * 0.5) + 'px';
      shelfEl.style.top = Math.round(y + T + T * 0.1 - 2) + 'px';
      for (i = 0; i < cnt; i++) {
        cur.cellPos[cell].x = x;
        cur.cellPos[cell].y = Math.round(y);
        cell++;
        x += T + GT;
      }
      y += T + pad + 6;
    }

    var rb = el.jjBoard.getBoundingClientRect();
    var rr = root.getBoundingClientRect();
    L.ox = rb.left - rr.left;
    L.oy = rb.top - rr.top;

    if (instant) { el.jjBoard.classList.add('is-instant'); }
    for (i = 0; i < cur.tiles.length; i++) { moveTile(cur.tiles[i], false); }
    if (instant) {
      void el.jjBoard.offsetWidth;
      el.jjBoard.classList.remove('is-instant');
    }
    markSlots();
  }

  /* ------------------------------------------------------------- game moves */

  function canAct() {
    return state === 'playing' && !busy && !!cur;
  }

  function squash(t, cls) {
    t.el.classList.remove('is-in', 'is-squash', 'is-wiggle', 'is-reveal');
    void t.face.offsetWidth;
    t.el.classList.add(cls);
  }

  function placeTile(t) {
    var s = firstFreeSlot();
    if (s < 0) { return; }
    t.slot = s;
    cur.slots[s] = t;
    cur.idle = 0;
    moveTile(t, true);
    squash(t, 'is-squash');
    sfx.place(s);
    markSlots();
    if (firstFreeSlot() < 0) { queueCheck(); }
  }

  function returnTile(t, quiet) {
    cur.slots[t.slot] = null;
    t.slot = -1;
    cur.idle = 0;
    moveTile(t, true);
    if (!quiet) {
      squash(t, 'is-squash');
      sfx.back();
      markSlots();
    }
  }

  function tapTile(t) {
    if (!canAct() || !t) { return; }
    if (t.locked) {
      squash(t, 'is-wiggle');
      sfx.nope();
      return;
    }
    if (t.slot >= 0) { returnTile(t, false); } else { placeTile(t); }
  }

  function typeLetter(ch) {
    if (!canAct()) { return; }
    var found = null;
    for (var i = 0; i < cur.tiles.length; i++) {
      var t = cur.tiles[i];
      if (!t.locked && t.slot < 0 && t.ch === ch && (!found || t.cell < found.cell)) { found = t; }
    }
    if (found && firstFreeSlot() >= 0) {
      placeTile(found);
    } else {
      sfx.nope();
      rePop(el.jjShelf0, 'is-need');
    }
  }

  function removeLast() {
    if (!canAct()) { return; }
    for (var i = cur.n - 1; i >= 0; i--) {
      var t = cur.slots[i];
      if (t && !t.locked) {
        returnTile(t, false);
        return;
      }
    }
    sfx.nope();
  }

  function clearAll() {
    if (!canAct()) { return; }
    var any = false;
    for (var i = 0; i < cur.n; i++) {
      var t = cur.slots[i];
      if (t && !t.locked) {
        returnTile(t, true);
        any = true;
      }
    }
    if (any) {
      sfx.back();
      markSlots();
    } else {
      sfx.nope();
    }
  }

  function shuffleTray() {
    if (!canAct()) { return; }
    var loose = cur.tiles.filter(function (t) { return !t.locked && t.slot < 0; });
    if (loose.length < 2) {
      sfx.nope();
      return;
    }
    loose.sort(function (a, b) { return a.cell - b.cell; });
    var cells = loose.map(function (t) { return t.cell; });
    var before = loose.map(function (t) { return t.ch; }).join('');
    var order = [];
    var i;
    for (i = 0; i < loose.length; i++) { order.push(i); }
    var keep = null;
    for (var tries = 0; tries < 60; tries++) {
      shuffleInPlace(order);
      var s = '';
      for (i = 0; i < order.length; i++) { s += loose[order[i]].ch; }
      if (s === before) { continue; }
      if (!keep) { keep = order.slice(); }
      if (tries < 40 && (isRude(s) || BY_LETTERS[s] || AVOID[s])) { continue; }
      keep = order.slice();
      break;
    }
    if (!keep) { keep = order; }
    for (i = 0; i < keep.length; i++) {
      loose[keep[i]].cell = cells[i];
      moveTile(loose[keep[i]], true);
    }
    sfx.shuffle();
  }

  function useHint() {
    if (!canAct()) { return; }
    var ans = cur.e.s;
    var i, t;
    var k = -1;
    for (i = 0; i < cur.n; i++) {
      t = cur.slots[i];
      if (t && t.locked) { continue; }
      if (!t || t.ch !== ans.charAt(i)) {
        k = i;
        break;
      }
    }
    if (k < 0) {
      // Everything already sits right: lock the first loose one in place.
      for (i = 0; i < cur.n; i++) {
        if (cur.slots[i] && !cur.slots[i].locked) {
          k = i;
          break;
        }
      }
      if (k < 0) { return; }
    }
    var need = ans.charAt(k);
    var donor = null;
    var rank = 0;
    for (i = 0; i < cur.tiles.length; i++) {
      t = cur.tiles[i];
      if (t.locked || t.ch !== need) { continue; }
      var r = t.slot === k ? 5 : (t.slot < 0 ? 4 : (ans.charAt(t.slot) !== need ? 3 : (t.slot > k ? 2 : 1)));
      if (r > rank || (r === rank && r === 2 && t.slot > donor.slot)) {
        rank = r;
        donor = t;
      }
    }
    if (!donor) { return; }

    var sitting = cur.slots[k];
    if (sitting && sitting !== donor) {
      cur.slots[k] = null;
      sitting.slot = -1;
      moveTile(sitting, true);
    }
    if (donor.slot >= 0) { cur.slots[donor.slot] = null; }
    donor.slot = k;
    donor.locked = true;
    cur.slots[k] = donor;
    cur.hints++;
    cur.idle = 0;
    cur.nudged = true;
    hintsUsed++;
    var cost = Math.min(HINT_COST, cur.value);
    cur.value -= cost;
    if (streak > 0) {
      streak = 0;
      renderStreak(false);
    }
    donor.el.classList.add('is-locked');
    moveTile(donor, true);
    squash(donor, 'is-reveal');
    markSlots();
    sfx.hint();
    el.jjHint.classList.remove('is-nudge');

    var hb = el.jjHint.getBoundingClientRect();
    var rr = root.getBoundingClientRect();
    if (cost > 0) {
      popup(root, hb.left - rr.left + hb.width / 2, hb.top - rr.top - 4, '-' + cost, '', 'is-cost');
    }
    burst(L.ox + cur.slotPos[k].x + L.ss / 2, L.oy + cur.slotPos[k].y + L.ss / 2, 8, 0.22);
    announce('Hint: slot ' + (k + 1) + ' is ' + need + '.');
    if (firstFreeSlot() < 0) { queueCheck(); }
  }

  function nudgeHint() {
    if (state !== 'playing') { return; }
    rePop(el.jjHint, 'is-nudge');
    say('Stuck? Try a hint.', 3200);
  }

  function queueCheck() {
    busy = true;
    // The clock stops the instant a right answer lands. A wrong one earns no
    // free thinking time, however often it is checked.
    var s = '';
    for (var i = 0; i < cur.n; i++) { s += cur.slots[i] ? cur.slots[i].ch : '_'; }
    clockHold = s === cur.e.s || !!BY_LETTERS[s];
    after(calm() ? 60 : 200, check);
  }

  function submit() {
    if (!canAct()) { return; }
    if (firstFreeSlot() >= 0) {
      sfx.nope();
      for (var i = 0; i < cur.n; i++) {
        if (!cur.slots[i]) { rePop(cur.slotEls[i], 'is-need'); }
      }
      return;
    }
    queueCheck();
  }

  function check() {
    if (!cur) { return; }
    var s = '';
    for (var i = 0; i < cur.n; i++) {
      if (!cur.slots[i]) {
        busy = false;
        clockHold = false;
        return;
      }
      s += cur.slots[i].ch;
    }
    if (s === cur.e.s || BY_LETTERS[s]) { win(BY_LETTERS[s] || cur.e); } else { wrong(); }
  }

  function wrong() {
    busy = false;
    clockHold = false;
    cur.idle = 0;
    var tk = ++wrongToken;
    rePop(el.jjBoard, 'is-wrong');
    after(450, function () {
      if (tk === wrongToken) { el.jjBoard.classList.remove('is-wrong'); }
    });
    sfx.wrong();
    mood('is-oops', 700);
    say(quip(OOPS), 1700);
    announce('Not quite. Try another order.');
  }

  function win(entry) {
    var tier = TIERS[tierId];
    var noHints = cur.hints === 0;
    var pts = cur.value;
    var bonus = 0;
    var i;

    used[cur.e.s] = 1;
    used[entry.s] = 1;
    recent.push(cur.e.s);
    if (recent.length > 45) { recent.shift(); }

    if (noHints) {
      streak++;
      bonus = 5 * Math.min(streak - 1, 10);
      if (streak > bestStreak) { bestStreak = streak; }
    } else {
      streak = 0;
    }
    score += pts + bonus;
    solved++;

    var secs = Math.max(tier.bonusMin, tier.bonus - Math.floor((solved - 1) / tier.bonusStep));
    secs = Math.max(0, secs - cur.hints * 2);
    timeLeft = Math.min(TIME_CAP, timeLeft + secs);

    for (i = 0; i < cur.n; i++) {
      var t = cur.slots[i];
      t.el.style.setProperty('--k', String(i));
      t.el.classList.remove('is-in', 'is-squash', 'is-wiggle', 'is-reveal');
      t.el.classList.add('is-win');
      if (!calm()) {
        burst(L.ox + cur.slotPos[i].x + L.ss / 2, L.oy + cur.slotPos[i].y + L.ss / 2, cur.n > 7 ? 3 : 4, 0.3);
      }
    }
    markSlotsOff();
    if (!calm()) { rePop(el.jjBoard, 'is-bump'); }

    renderScore(true);
    renderStreak(noHints);
    renderClock(true);
    if (secs > 0) { timePop(secs); }
    popup(el.jjBoard, L.popX, L.popY, '+' + (pts + bonus),
      bonus ? 'streak x' + streak + '  +' + bonus : '', '');
    sfx.win(streak);
    mood('is-happy', 800);
    say(entry !== cur.e ? 'Also a word. Nice!' : quip(QUIPS), 0);
    announce('Correct: ' + entry.w + '. ' + (pts + bonus) + ' points.');

    var hold = calm() ? 650 : 470 + cur.n * 30;
    after(hold, function () {
      for (var j = 0; j < cur.tiles.length; j++) { cur.tiles[j].el.classList.add('is-out'); }
    });
    after(hold + 170, nextWord);
  }

  function markSlotsOff() {
    for (var i = 0; i < cur.n; i++) { cur.slotEls[i].classList.remove('is-next'); }
  }

  function nextWord() {
    var e = pickWord();
    if (!e) {
      endGame(true);
      return;
    }
    lastClue = e.clue;
    wordIdx++;
    buildWord(e);
    layout(true);
    showClue();
    busy = false;
    clockHold = false;
    var given = TIERS[tierId].give ? ' The first letter is in place.' : '';
    announce('New word, ' + e.n + ' letters' + (e.phrase ? ', two words' : '') + '. Clue: ' + e.clue + '.' + given);
  }

  /* ------------------------------------------------------------ game states */

  function setState(s) {
    state = s;
    root.setAttribute('data-state', s);
    el.jjTitle.hidden = s !== 'title';
    el.jjPause.hidden = s !== 'paused';
    el.jjOver.hidden = s !== 'over';
    el.jjPlay.hidden = !(s === 'playing' || s === 'paused');
    el.jjPauseBtn.disabled = s !== 'playing';
  }

  function focusOn(node) {
    try { node.focus({ preventScroll: true }); } catch (err) { /* older browsers */ }
  }

  function dropFocus() {
    var a = document.activeElement;
    if (a && a !== document.body && root.contains(a) && a.blur) { a.blur(); }
  }

  function startGame() {
    audioUnlock();
    score = 0;
    streak = 0;
    bestStreak = 0;
    solved = 0;
    hintsUsed = 0;
    wordIdx = 0;
    timeLeft = TIME_START;
    clockHold = false;
    busy = false;
    used = Object.create(null);
    timers.length = 0;
    lastClue = '';
    fxCount = 0;
    shownSecs = -1;
    shownFrac = -1;
    el.jjBoard.classList.remove('is-wrong', 'is-bump');
    el.jjHint.classList.remove('is-nudge');
    mood('', 0);
    setState('playing');
    dropFocus();
    renderScore(false);
    renderStreak(false);
    renderClock(true);
    fxResize();
    nextWord();
    sfx.start();
    ensureLoop();
  }

  function pauseGame() {
    if (state !== 'playing') { return; }
    setState('paused');
    stopLoop();
    fxCount = 0;
    fxClear();
    fxDirty = false;
    focusOn(el.jjResume);
    announce('Paused.');
  }

  function resumeGame() {
    if (state !== 'paused') { return; }
    audioUnlock();
    setState('playing');
    dropFocus();
    layout(true);
    ensureLoop();
    announce('Back to the blocks.');
  }

  function rankFor(n) {
    if (n >= 22) { return 'Grand Jumble Wizard'; }
    if (n >= 16) { return 'Head Elf of Spelling'; }
    if (n >= 11) { return 'Workshop Wordsmith'; }
    if (n >= 7) { return 'Tinsel Untangler'; }
    if (n >= 4) { return 'Cocoa Stirrer'; }
    if (n >= 1) { return 'Snowflake Rookie'; }
    return 'Still warming up';
  }

  function endGame(cleared) {
    if (state === 'over') { return; }
    var tier = TIERS[tierId];
    var prev = getBest(tierId);
    var isBest = score > prev;
    if (isBest) { lsSet(tier.key, score); }
    timers.length = 0;
    busy = true;
    if (cur && !cleared) {
      recent.push(cur.e.s);
      if (recent.length > 45) { recent.shift(); }
    }

    el.jjOverTitle.textContent = cleared ? 'Every word!' : 'Time\'s up!';
    el.jjRank.textContent = rankFor(solved) + ' - ' + tier.name + ' level';
    el.jjFinal.textContent = String(score);
    el.jjNewBest.hidden = !isBest;
    el.jjOverBest.textContent = isBest
      ? (prev > 0 ? 'Old best: ' + prev : 'Your first score here!')
      : 'Best: ' + Math.max(prev, score);
    el.jjStWords.textContent = String(solved);
    el.jjStStreak.textContent = String(bestStreak);
    el.jjStHints.textContent = String(hintsUsed);
    el.jjMissed.textContent = '';
    if (cleared) {
      el.jjMissed.textContent = 'You unscrambled the whole list. The elves are speechless.';
    } else if (cur) {
      el.jjMissed.appendChild(document.createTextNode('The last jumble was '));
      var st = document.createElement('strong');
      st.textContent = cur.e.w;
      el.jjMissed.appendChild(st);
      el.jjMissed.appendChild(document.createTextNode('.'));
    }
    el.jjOverJot.classList.toggle('is-happy', isBest || solved >= 7);
    el.jjOverJot.classList.toggle('is-sleepy', !isBest && solved === 0);

    overAt = now();
    setState('over');
    renderBest();
    focusOn(el.jjAgain);
    announce((cleared ? 'You solved every word. ' : 'Time is up. ') + 'Score ' + score + '.' + (isBest ? ' New best!' : ''));

    if (isBest) {
      sfx.over();
      sfx.best();
      if (!calm()) {
        var w = root.clientWidth;
        var h = root.clientHeight;
        burst(w * 0.5, h * 0.3, 60, 0.5);
        burst(w * 0.2, h * 0.36, 30, 0.42);
        burst(w * 0.8, h * 0.36, 30, 0.42);
      }
    } else {
      sfx.over();
    }
  }

  function toTitle() {
    timers.length = 0;
    stopLoop();
    fxCount = 0;
    fxClear();
    setState('title');
    renderBest();
    focusOn(el.jjPlayBtn);
  }

  /* ------------------------------------------------------------ title screen */

  var tierButtons = root.querySelectorAll('.jj-tier');

  function renderBest() {
    var best = getBest(tierId);
    el.jjBest.textContent = '';
    if (best > 0) {
      el.jjBest.appendChild(document.createTextNode(TIERS[tierId].name + ' best: '));
      var st = document.createElement('strong');
      st.textContent = String(best);
      el.jjBest.appendChild(st);
    } else {
      el.jjBest.textContent = 'No ' + TIERS[tierId].name + ' score yet.';
      var more = document.createElement('span');
      more.className = 'jj-best__more';
      more.textContent = ' Go set one!';
      el.jjBest.appendChild(more);
    }
  }

  function selectTier(id, save) {
    if (!TIERS[id]) { return; }
    tierId = id;
    for (var i = 0; i < tierButtons.length; i++) {
      var on = tierButtons[i].getAttribute('data-tier') === id;
      tierButtons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (save) { lsSet(KEY_TIER, id); }
    renderBest();
  }

  /* ------------------------------------------------------------------ sound */

  function renderSound() {
    el.jjSound.classList.toggle('is-muted', muted);
    el.jjSound.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
  }

  function toggleSound() {
    muted = !muted;
    lsSet(KEY_MUTED, muted ? '1' : '0');
    renderSound();
    if (!muted) {
      audioUnlock();
      window.setTimeout(function () { sfx.hint(); }, 60);
    }
  }

  /* ----------------------------------------------------------------- wiring */

  /* A press acts at once, so blocks feel snappy. The click that the same press
     produces when the finger lifts is then ignored, however long it was held.
     A click with no press behind it (keyboard, switch access, a screen
     reader) still does the work. */
  var pressed = Object.create(null);

  function onTileDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) { return; }
    var b = ev.target && ev.target.closest ? ev.target.closest('.jj-tile') : null;
    if (!b) { return; }
    pressed[ev.pointerId] = b;
    b.__held = true;
    b.__upAt = 0;
    tapTile(b.__tile);
  }

  function onTileUp(ev) {
    var b = pressed[ev.pointerId];
    if (!b) { return; }
    delete pressed[ev.pointerId];
    b.__held = false;
    b.__upAt = now();
  }

  function onTileClick(ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest('.jj-tile') : null;
    if (!b) { return; }
    if (ev.detail !== 0 && (b.__held || (b.__upAt && now() - b.__upAt < 600))) {
      // The press already did the work. Let go of focus so keys keep working.
      b.__upAt = 0;
      if (b.blur) { b.blur(); }
      return;
    }
    tapTile(b.__tile);
  }

  function clickThenBlur(node, fn) {
    node.addEventListener('click', function (ev) {
      fn();
      if (ev.detail > 0 && node.blur) { node.blur(); }
    });
  }

  if (window.PointerEvent) {
    el.jjTiles.addEventListener('pointerdown', onTileDown);
    document.addEventListener('pointerup', onTileUp);
    document.addEventListener('pointercancel', onTileUp);
  }
  el.jjTiles.addEventListener('click', onTileClick);

  /* The game-over card lands right where fingers were just tapping blocks.
     For a moment it ignores taps and keys, so nobody restarts (or leaves for
     the Workshop) before seeing their score. */
  function tooSoon() {
    return state === 'over' && now() - overAt < 700;
  }
  root.addEventListener('click', function (ev) {
    if (tooSoon() && el.jjOver.contains(ev.target)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);

  clickThenBlur(el.jjShuffle, shuffleTray);
  clickThenBlur(el.jjClear, clearAll);
  clickThenBlur(el.jjHint, useHint);
  clickThenBlur(el.jjPauseBtn, pauseGame);
  clickThenBlur(el.jjSound, toggleSound);

  el.jjPlayBtn.addEventListener('click', startGame);
  el.jjAgain.addEventListener('click', startGame);
  el.jjRestart.addEventListener('click', startGame);
  el.jjResume.addEventListener('click', resumeGame);
  el.jjQuit.addEventListener('click', toTitle);
  el.jjLevels.addEventListener('click', toTitle);

  for (var tb = 0; tb < tierButtons.length; tb++) {
    (function (btn) {
      btn.addEventListener('click', function () { selectTier(btn.getAttribute('data-tier'), true); });
    })(tierButtons[tb]);
  }

  function onButton() {
    var a = document.activeElement;
    return !!(a && a !== document.body && (a.tagName === 'BUTTON' || a.tagName === 'A'));
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) { return; }
    var key = ev.key;
    if (!key) { return; }

    if (state === 'playing') {
      var a = document.activeElement;
      var onTile = !!(a && a.classList && a.classList.contains('jj-tile'));
      if (key === 'Escape' || key === 'Esc') {
        ev.preventDefault();
        pauseGame();
      } else if (key.length === 1 && /[a-zA-Z]/.test(key)) {
        ev.preventDefault();
        root.classList.add('has-kbd');
        if (!ev.repeat) { typeLetter(key.toUpperCase()); }
      } else if (key === 'Backspace') {
        ev.preventDefault();
        if (ev.shiftKey) { clearAll(); } else { removeLast(); }
      } else if (key === 'Delete') {
        ev.preventDefault();
        clearAll();
      } else if (key === 'Enter') {
        // On a focused block or button, Enter presses it, as buttons do.
        if (!onButton() && !onTile) {
          ev.preventDefault();
          if (!ev.repeat) { submit(); }
        }
      } else if (key === ' ' || key === 'Spacebar') {
        if (!onButton()) {
          ev.preventDefault();
          if (!ev.repeat) { shuffleTray(); }
        }
      } else if (key === '?' || key === '/') {
        ev.preventDefault();
        if (!ev.repeat) { useHint(); }
      }
      return;
    }

    if (state === 'paused') {
      if (key === 'Escape' || key === 'Esc') {
        ev.preventDefault();
        resumeGame();
      }
      return;
    }

    if (key === 'Enter' && !ev.repeat) {
      // Enter starts a run from anywhere that is not another button. On the
      // title it also starts from the level that is already picked.
      var at = document.activeElement;
      var onPicked = state === 'title' && !!(at && at.classList && at.classList.contains('jj-tier') &&
        at.getAttribute('aria-pressed') === 'true');
      if (onPicked || !onButton()) {
        ev.preventDefault();
        if (!tooSoon()) { startGame(); }
      }
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (state === 'playing') { pauseGame(); }
      stopLoop();
    } else {
      ensureLoop();
    }
  });

  // Sound may only start from a real tap, click or key press.
  ['pointerup', 'touchend', 'click', 'keydown'].forEach(function (type) {
    document.addEventListener(type, audioUnlock, { passive: true });
  });

  window.addEventListener('storage', function (ev) {
    if (ev && ev.key === KEY_MUTED) {
      muted = ev.newValue === '1';
      renderSound();
    }
  });

  // During play nothing scrolls, zooms, selects or pops up a menu.
  function guard(ev) {
    if (state === 'playing' && ev.cancelable) { ev.preventDefault(); }
  }
  root.addEventListener('touchmove', guard, { passive: false });
  root.addEventListener('contextmenu', guard);
  root.addEventListener('selectstart', guard);
  root.addEventListener('dblclick', guard);
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) {
    document.addEventListener(type, guard, { passive: false });
  });

  var tidy = function (ev) {
    var t = ev.target;
    if (t && t.classList) {
      if (t.classList.contains('jj-tile__face') && t.parentNode && ev.animationName !== 'jj-hop') {
        t.parentNode.classList.remove('is-in', 'is-squash', 'is-wiggle', 'is-reveal');
      } else if (t.classList.contains('is-need')) {
        t.classList.remove('is-need');
      } else if (ev.animationName === 'jj-statpop') {
        t.classList.remove('is-pop');
      } else if (ev.animationName === 'jj-bump') {
        t.classList.remove('is-bump');
      }
    }
  };
  root.addEventListener('animationend', tidy);

  var resizeQueued = false;
  function onResize() {
    if (resizeQueued) { return; }
    resizeQueued = true;
    window.requestAnimationFrame(function () {
      resizeQueued = false;
      fxResize();
      layout(true);
    });
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', function () {
    onResize();
    window.setTimeout(onResize, 300);
  });
  try {
    if (window.ResizeObserver) { new window.ResizeObserver(onResize).observe(el.jjBoard); }
  } catch (err) { /* resize events cover it */ }
  try {
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(onResize);
    }
  } catch (err) { /* fine */ }

  /* -------------------------------------------------------------------- boot */

  (function boot() {
    var fine = query('(hover: hover) and (pointer: fine)');
    if (fine && fine.matches) {
      root.classList.add('has-kbd');
      el.jjKeys.hidden = false;
    }
    // If the shared header did not arrive, keep a way back to the Workshop.
    var head = document.querySelector('[data-lodge-header]');
    if (!head || !head.querySelector('a')) { el.jjBackLink.hidden = false; }

    renderSound();
    selectTier(tierId, false);
    setState('title');
    fxResize();
  })();

  /* Test hooks. state() and score() are the contract; the rest helps playtests. */
  window.__game = {
    state: function () { return state; },
    score: function () { return score; },
    _peek: function () {
      return {
        tier: tierId, timeLeft: timeLeft, streak: streak, solved: solved, busy: busy,
        answer: cur ? cur.e.w : '', letters: cur ? cur.e.s : '', clue: cur ? cur.e.clue : '',
        tray: cur ? cur.tiles.filter(function (t) { return t.slot < 0; })
          .sort(function (a, b) { return a.cell - b.cell; }).map(function (t) { return t.ch; }).join('') : '',
        placed: cur ? cur.slots.map(function (t) { return t ? t.ch : '_'; }).join('') : '',
        size: Math.round(L.ss / L.k), slot: L.ss, words: WORDS.length
      };
    },
    _setTime: function (secs) {
      if (typeof secs === 'number' && secs >= 0) { timeLeft = secs; }
    },
    // Puts one particular word on the board, for layout checks.
    _load: function (word) {
      var e = BY_LETTERS[String(word).toUpperCase().split(' ').join('')];
      if (!e || state !== 'playing' || busy) { return false; }
      buildWord(e);
      layout(true);
      showClue();
      return true;
    }
  };
})();
