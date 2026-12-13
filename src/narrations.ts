export const getNarrativeForRoll = (
  roll: number,
  max: number = 20,
  lang: 'en' | 'fa' = 'en'
): string => {
  const isFa = lang === 'fa';

  // 0.1% chance for Legendary
  if (Math.random() < 0.001) {
    const legendaries = isFa
      ? [
          'یه لحظه کل دنیا مکث کرد که شانس تورو ببینه!',
          'حتی دی‌ام هم یه تای ابروش رفت بالا!',
          'این تاسی که انداختی تا چند وقت تو میخانه‌ها تعریف میشه.',
          'انگار یه اژدهای پیر اون دوردورا لبخند زد.',
          'تقدیر الان کاملاً گیج شده، دستت درد نکنه!',
          'تاس‌ها از این به بعد اسمتو یادشون می‌مونه.',
        ]
      : [
          "Reality hesitates for a heartbeat.",
          "Even the Dungeon Master raises an eyebrow.",
          "The Weave itself applauds.",
          "Somewhere, an ancient dragon smiles.",
          "A forgotten prophecy just came true.",
          "Time pauses to admire your luck.",
          "Destiny has been thoroughly confused.",
          "The dice remember your name.",
          "Every tavern will tell this story differently.",
          "History quietly changes course."
        ];
    return legendaries[Math.floor(Math.random() * legendaries.length)];
  }

  const percentage = max > 0 ? roll / max : 0.5;

  if (percentage <= 0.2) {
    const criticalFailures = isFa
      ? [
          'شانس امروز اصلاً رو به روت نیست رفیق!',
          'حتی گابلین‌ها هم انتظار بیشتری ازت داشتن.',
          'این یکی بدجوری خراب شد، بیا وانمود کنیم کسی ندید!',
          'انگار تاس خودش از خجالت سرشو انداخت پایین.',
          'یه جای کار میلنگه... ولی اشکال نداره، قهرمانا هم زمین می‌خورن.',
          'بدشانسی دقیقاً همین الان سر رسید!',
          'دی‌ام الان داره زیر لب می‌خنده، حواست باشه.',
          'بذار اینو بنویسیم پای گرم کردن دست!',
          'تاس رو اشتباهی بغل نکردی؟ این چه عددیه آخه!',
          'خب... حداقل یه خاطره بامزه شد واسه جمع!',
        ]
      : [
          "The fates have abandoned you.",
          "Even goblins expected better.",
          "A spectacular disaster unfolds.",
          "Fortune looks the other way.",
          "The dungeon claims another victim.",
          "Somewhere, a lich is laughing.",
          "Your ancestors collectively sighed.",
          "Even your dice seem embarrassed.",
          "Chaos answers before courage.",
          "The crows will remember this day.",
          "A painful lesson has been learned.",
          "The darkness celebrates your mistake.",
          "The worst path was somehow chosen.",
          "The gods remain silent.",
          "Misfortune has excellent timing.",
          "The dungeon feeds on failures like this.",
          "That could have gone better.",
          "Every legend has its embarrassing chapter.",
          "Fate rolled against you.",
          "Better pretend nobody saw that."
        ];
    return criticalFailures[Math.floor(Math.random() * criticalFailures.length)];
  }

  if (percentage <= 0.45) {
    const lows = isFa
      ? [
          'کم آورد یه ذره، ولی هنوز تموم نشده!',
          'شانس انگار حواسش پرت شده یه طرف دیگه.',
          'بهترین حالت نبود، حواستو جمع‌تر کن.',
          'میشه باهاش سر کرد، ولی خب دلچسبم نیست.',
          'قهرمان‌ترین آدم‌ها هم بعضی وقتا پاشون می‌لغزه.',
          'هوا یکم سنگین شد، آماده‌باش!',
          'این دفعه نگرفت، نوبت بعدی جبرانش می‌کنی.',
          'تاس داره صبرت رو امتحان می‌کنه.',
        ]
      : [
          "Fortune seems distracted.",
          "The shadows grow longer.",
          "The dungeon hungers for mistakes.",
          "A poor omen.",
          "Luck slips away.",
          "Even heroes stumble.",
          "Better stay alert.",
          "Darkness inches closer.",
          "The path grows uncertain.",
          "The fates remain unconvinced.",
          "Hope flickers, but survives.",
          "Not your finest moment.",
          "Every setback teaches something.",
          "The enemy senses weakness.",
          "Better prepare for what's next.",
          "Your confidence wavers.",
          "The torch burns a little dimmer.",
          "The silence feels heavier.",
          "The dice demand patience.",
          "Trouble stirs nearby."
        ];
    return lows[Math.floor(Math.random() * lows.length)];
  }

  if (percentage <= 0.65) {
    const mediums = isFa
      ? [
          'بد نیست، قصه همچنان ادامه داره.',
          'نه سیخ بسوزه نه کباب؛ یه نتیجه معمولی و خوب.',
          'مسیر هنوز درازه، همین فرمون برو جلو.',
          'کارو راه می‌ندازه، جای شکرش باقیه!',
          'یه قدم دیگه تو ماجراجویی امشب.',
          'تاس سرش تو لاک خودشه؛ نه قهر کرده نه زیادی لطف کرده.',
          'همین که سالم موندیم خودش غنیمته!',
          'ببینیم تاس بعدی چی تو آستینش داره.',
        ]
      : [
          "The story goes on.",
          "Nothing gained, nothing lost.",
          "A fair outcome.",
          "Every journey has ordinary steps.",
          "The dice remain mysterious.",
          "The road stretches onward.",
          "The outcome is... acceptable.",
          "Not every tale begins with glory.",
          "Fate keeps its secrets.",
          "Another page in the adventure.",
          "Balance has its place.",
          "The next roll may tell a different story.",
          "Keep moving.",
          "The quest is far from over.",
          "Sometimes surviving is enough.",
          "The dungeon remains silent.",
          "One roll does not define a hero.",
          "The fire still burns.",
          "An expected result.",
          "Adventure waits around the corner."
        ];
    return mediums[Math.floor(Math.random() * mediums.length)];
  }

  if (percentage <= 0.85) {
    const highs = isFa
      ? [
          'ایول! خیلی هم تمیز و به‌موقع نشست.',
          'شانس قشنگ دستشو گذاشت رو شونه‌ت!',
          'دمت گرم، این یکی حسابی امیدوارکننده‌ست.',
          'یه تاس مشتی که خیالتو راحت می‌کنه.',
          'حس شیشمت خوب کار کرد این بار!',
          'مسیر جلوتر یهویی روشن‌تر شد.',
          'اگر اینجوری پیش بری، دی‌ام کارش سخته امشب!',
          'خیلی خوب بود، نزدیک بود بترکونی!',
        ]
      : [
          "A promising omen.",
          "Luck lends you a helping hand.",
          "Better than most adventurers could hope for.",
          "A worthy roll.",
          "Fortune remains your companion.",
          "The road ahead seems brighter.",
          "Your confidence is well placed.",
          "The winds favor your journey.",
          "A respectable outcome.",
          "Not legendary... but close.",
          "The odds lean in your favor.",
          "Success whispers your name.",
          "A skilled adventurer would be proud.",
          "The next challenge feels smaller already.",
          "A spark of destiny reveals itself.",
          "Your instincts rarely fail.",
          "Courage and fortune meet halfway.",
          "The adventure continues in your favor.",
          "A clean victory begins with a roll like this.",
          "Even fate nods in approval."
        ];
    return highs[Math.floor(Math.random() * highs.length)];
  }

  const criticalSuccesses = isFa
    ? [
        'عجب تاسی! ترکوندی رسماً!',
        'ستاره‌ها هم الان دارن برات دست می‌زنن!',
        'بهترین تاسی که یه قهرمان می‌تونست بخواد!',
        'دشمنات همین الان دو قدم رفتن عقب.',
        'حتی اژدها هم به این پرتاب احترام می‌ذاره!',
        'این دیگه آخرِ خوش‌شانسی و مهارت بود!',
        'شاعرهای میخانه امشب آهنگشو می‌سازن!',
        'تمام بازی امشب رو با همین یه تاس برگردوندی!',
        'بدون کوچک‌ترین نقصی؛ دست‌مریزاد!',
        'جادو دقیقاً همون‌جوری چرخید که تو خواستی!',
      ]
    : [
        "The Weave bends to your will.",
        "Even the stars approve of this fate.",
        "The gods have smiled upon you today.",
        "Your legend grows with every roll.",
        "Fortune walks proudly at your side.",
        "A hero couldn't have asked for better.",
        "The dungeon trembles before your resolve.",
        "Destiny has chosen its champion.",
        "Every path now leads to glory.",
        "Victory was written long before this roll.",
        "The old magic answers your call.",
        "Even dragons would respect that throw.",
        "Your enemies suddenly feel less confident.",
        "The air itself crackles with triumph.",
        "The tavern bards just found their next song.",
        "The dice sing of greatness.",
        "Every gamble has led to this moment.",
        "A flawless stroke of fate.",
        "The realm itself seems to cheer.",
        "Fortune owes you no explanation."
      ];
  return criticalSuccesses[Math.floor(Math.random() * criticalSuccesses.length)];
};
