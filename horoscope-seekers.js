// Pythia's wording for Chiron, the North Node and Lilith, used by the monthly and yearly horoscopes.

const about = {
  Chiron: ["Chiron, where you heal", "Chiron is a small, icy body that circles between Saturn and Uranus. Astrologers link it to an old hurt, and to the wisdom that grows out of looking after it."],
  "North Node": ["The North Node, where you are heading", "The North Node isn’t a planet but the point where the Moon’s path crosses the Sun’s. Astrologers read it as a compass that shows which way you are growing, even when it feels unfamiliar."],
  Lilith: ["Lilith, where you refuse to shrink", "Lilith, also called the Black Moon, is the far point of the Moon’s orbit. It stands for the part of you that is instinctive, honest and not interested in being polite."],
};

/** Where each one is travelling, by house. */
const places = {
  Chiron: {
    1: "you may feel sensitive about how you come across, and kinder to yourself once you admit it", 2: "an old worry about money or about being good enough is ready to be looked at calmly",
    3: "you find words for something you could never explain, and other people recognise themselves in it", 4: "a family wound or a memory of home asks for care instead of silence",
    5: "you are learning to play, create or love without waiting for permission", 6: "you are learning a gentler way to work, and that rest is part of the job",
    7: "relationships show you an old sore spot, and the right people help you with it", 8: "trust is the lesson, and sharing a fear makes it smaller",
    9: "you question something you were taught to believe and find your own version of it", 10: "an old disappointment about work or recognition begins to lose its grip",
    11: "you may remember feeling left out, which makes you good at welcoming others", 12: "something you have carried privately for years can be put down, little by little",
  },
  "North Node": {
    1: "growth comes from choosing for yourself, even when others would choose differently", 2: "growth comes from building your own security, one steady step at a time",
    3: "growth comes from asking questions, writing and talking to the people around you", 4: "growth comes from putting down roots and giving your private life its due",
    5: "growth comes from joy, from making things and from letting yourself be seen", 6: "growth comes from good habits and from being useful in small, real ways",
    7: "growth comes from partnership, and from letting someone meet you halfway", 8: "growth comes from trust, shared plans and letting an old chapter close",
    9: "growth comes from travel, study and anything that stretches your view of the world", 10: "growth comes from taking your ambitions seriously and accepting more responsibility",
    11: "growth comes from friends, groups and a future you imagine together", 12: "growth comes from quiet, rest and listening to yourself",
  },
  Lilith: {
    1: "you are less willing to soften who you are to make others comfortable", 2: "you want to be paid and valued properly, and you will say so",
    3: "you say out loud what others only think", 4: "you may refuse a family role that never suited you",
    5: "your desires and your creative side are bolder than usual", 6: "you have no patience left for thankless tasks",
    7: "you want relationships without pretending", 8: "strong attractions and strong boundaries come at the same time",
    9: "you question anyone who claims to have all the answers", 10: "you would rather be respected than liked at work",
    11: "you may walk away from a group that asks you to be smaller", 12: "dreams and hidden feelings speak loudly, so give them some privacy",
  },
};

/** The full reading, then a short clause for lists: [easy, hard, easy in brief, hard in brief]. */
const readings = {
  Chiron: {
    Sun: ["You feel more at peace with who you are. Talking about something you once found hard can help another person, and it shows you how far you have come.", "Your confidence may feel bruised, often because of something that happened long ago. Be patient with yourself, and don’t let one criticism stand for the whole truth.", "you make peace with a part of yourself", "an old bruise to your confidence needs kindness"],
    Moon: ["An old sadness becomes easier to carry, and someone’s kindness reaches you at the right moment. It is a good time to forgive, yourself included.", "You may be touchy, or miss someone more than you expected. Let yourself feel it in good company, and choose people who don’t try to fix you.", "an old sadness becomes lighter", "you may be more easily hurt than usual"],
    Mercury: ["You find the right words for a difficult subject. Writing, a good talk or sound advice can clear up something that has confused you for years.", "You may doubt what you know, or hear criticism where none was meant. Ask people to explain, and speak even if your voice shakes a little.", "you find words for something difficult", "you may doubt your own words"],
    Venus: ["Love becomes gentler and more honest. You can show someone the less polished side of you and find that they stay.", "An old fear of rejection can colour what happens now. Notice when you are reacting to the past, and ask for reassurance plainly.", "love feels safe enough for honesty", "an old fear of rejection may stir"],
    Mars: ["You learn to use your strength without hurting yourself or others. A skill you once found difficult begins to come naturally.", "You may hesitate, or push too hard to hide that you are unsure. Go at a pace you can keep, and treat a setback as practice.", "you trust your own strength again", "you may hesitate or push too hard"],
    Jupiter: ["Hope returns where you had quietly given up. A teacher, a book or a journey can change the way you see an old problem.", "A promise or a belief may let you down a little. Keep the hope and adjust the plan, because one disappointment doesn’t decide the rest.", "hope returns where you had given up", "a belief or a promise may disappoint"],
    Saturn: ["You come to terms with a limit, and it stops feeling like a failure. Steady care, a little at a time, mends more than one brave effort.", "You may feel judged, or judge yourself too harshly. Ask whose standards you are trying to meet, and lower the bar to something human.", "you make peace with a limit", "you may judge yourself too harshly"],
    ASC: ["People are drawn to your honesty. You don’t have to seem perfect, and meeting someone who understands can do you a lot of good.", "You may feel exposed, or think that everyone can see your weak points. Most people are only thinking of their own, so show up anyway.", "people respond to your honesty", "you may feel more exposed than usual"],
    MC: ["What you have lived through becomes useful in your work. You may guide or teach someone, or be recognised for a quality you used to hide.", "An old disappointment about work or recognition can return. Look at what it taught you, and don’t let it choose your next step.", "your experience becomes useful at work", "an old disappointment about work may return"],
    Chiron: ["You see how much has healed since the last time this subject came up. It is a good moment to help someone who is where you used to be.", "This is a milestone that everyone reaches at certain ages. An old hurt asks for attention one more time, and you have far more wisdom to meet it with now.", "you see how much has healed", "an old hurt asks for your attention"],
  },
  "North Node": {
    Sun: ["You feel that you are in the right place, and useful people appear. Say yes to the chance that makes you a little nervous, because it points the way forward.", "What you want and where life is pulling you don’t quite match. Let go of a role you have outgrown, even if you were good at it.", "you feel you are on the right road", "life asks you to let go of an old role"],
    Moon: ["Someone who matters may come into your life, or a family tie grows stronger. Follow what feels like home.", "Old habits feel comforting and also keep you where you are. Be kind about it, and change one of them.", "an important bond grows stronger", "an old habit holds you back"],
    Mercury: ["A conversation, a course or a message points you in a good direction. Write down the ideas that come to you now.", "You may get advice from every side and agree with all of it. Be still for a while, and then decide for yourself.", "a conversation points the way", "too much advice can confuse you"],
    Venus: ["A meeting can feel as if it was meant to be. Love, friendship and beauty all lead you somewhere worth going.", "You may have to choose between what is pleasant and what helps you grow. The honest choice is usually the one you already know.", "a meeting can feel meant to be", "you choose between comfort and growth"],
    Mars: ["Your courage has a direction. Take the first step, and the next one will be easier to see.", "You may be fighting for something you no longer want. Check the goal before you spend more energy on it.", "your courage finds its direction", "you may be fighting the wrong battle"],
    Jupiter: ["A door opens onto something larger, often through a person who believes in you. Accept the help.", "You may be offered more than one good road. Choose the one that will still matter to you in a few years.", "a larger opportunity comes into view", "you can’t take every road at once"],
    Saturn: ["Patient work leads somewhere at last. An older person or a long commitment helps you find your footing.", "A duty and your future pull in different directions. Finish what is fair to finish, and hand over the rest.", "patient work leads somewhere", "duty and the future pull apart"],
    ASC: ["The people you meet now can change your course. Introduce yourself, and let others see where you want to go.", "You may feel torn between pleasing someone and following your own path. Explain what you need without apologising for it.", "the right people cross your path", "you choose between pleasing others and your own path"],
    MC: ["Your work and your sense of purpose come closer together. A step up, or a change of direction, can feel surprisingly natural.", "Home and ambition may compete for your time. Decide what success means to you before someone else decides it.", "work and purpose come together", "home and ambition compete for your time"],
    "North Node": ["You return to a path you chose years ago and see it with new eyes. What felt like a beginning then can move forward now.", "This is a crossroads that comes round every few years. Look at where you have been heading, and correct the course if you need to.", "an old path opens again", "you reach a crossroads"],
  },
  Lilith: {
    Sun: ["You are comfortable being yourself, including the parts that don’t please everyone. People respect you for it.", "You may meet someone who wants you to be quieter or easier. Stay polite if you can, and stay yourself in any case.", "you are at ease being fully yourself", "someone may want you to be quieter"],
    Moon: ["You trust your instincts, and they serve you well. Say what you need without wrapping it up.", "Feelings are raw, and old anger may surface. Give it a private outlet first, and talk when you know what it is about.", "your instincts serve you well", "raw feelings come to the surface"],
    Mercury: ["You can say something difficult clearly and without cruelty. Good writing and honest talks come out of this.", "The truth may come out faster than you planned. Ask yourself whether it is honest or only sharp.", "you can say a hard thing well", "the truth may come out too sharply"],
    Venus: ["Attraction is strong, and you know what you like. Enjoy it without explaining yourself.", "You may want someone who isn’t good for you, or feel jealous. Keep your standards, and let the spell wear off before you decide.", "attraction is strong and honest", "a tempting attraction may not be good for you"],
    Mars: ["You stand up for yourself without having to raise your voice. Your energy is fierce and useful.", "Anger comes quickly, especially if you feel controlled. Move your body first, and set the boundary second.", "you stand up for yourself", "anger comes quickly if you feel controlled"],
    Jupiter: ["You speak up for something you believe in, and others join you. Being different helps you now.", "You may go too far to prove a point. You can be right and still leave the other person some dignity.", "being different helps you", "you may go too far to prove a point"],
    Saturn: ["You set a firm boundary, and it holds. People learn what they can and can’t ask of you.", "You may run into a rule or a person who wants to keep you in your place. Choose your battle, and keep a record.", "you set a boundary that holds", "a rule or an authority may provoke you"],
    ASC: ["You have a strong presence, and people notice. Dress, speak and act the way you like.", "People may react strongly to you, for or against. That says as much about them as it does about you.", "you have a strong presence", "people may react strongly to you"],
    MC: ["You can be bold at work and be taken seriously. An unusual choice may suit your career.", "You may clash with an authority or be talked about. Let your work answer, and keep private matters private.", "boldness at work pays off", "a clash with authority is possible"],
    Lilith: ["You remember what you once refused to give up, and you are glad that you didn’t. Trust that part of you again.", "A subject you thought was settled asks for honesty once more. Look at where you have been making yourself smaller, and stop.", "you trust your wilder side again", "you notice where you have made yourself smaller"],
  },
};
const pick = (from) => Object.fromEntries(Object.entries(readings).map(([body, points]) => [body, Object.fromEntries(Object.entries(points).map(([p, r]) => [p, { easy: r[from], hard: r[from + 1] }]))]));

module.exports = {
  SEEKERS: Object.keys(about), about, places, transits: pick(0), briefs: pick(2),
  points: { Chiron: "an old hurt and what it taught you", "North Node": "the path you are on", Lilith: "your wilder, more honest side" },
  verbs: {
    Chiron: { easy: ["soothes", "helps to heal"], hard: ["touches a sore spot in", "asks for care with"] },
    "North Node": { easy: ["gives direction to", "opens the way for"], hard: ["asks you to rethink", "puts a crossroads in"] },
    Lilith: { easy: ["brings out the honesty in", "emboldens"], hard: ["provokes", "stirs up"] },
  },
  dayTitle: { Chiron: ["a day for healing", "a day to treat yourself kindly"], "North Node": ["a day that points the way", "a day at the crossroads"], Lilith: ["a day to trust your instincts", "a day to be honest with yourself"] },
  arrives: {
    Chiron: ["Chiron brings relief to something that has been tender for a long time.", "Chiron presses on a tender spot, usually so that it can finally get some care."],
    "North Node": ["The North Node points ahead, and a meeting or an offer can show you where to go next.", "The North Node asks what you need to leave behind in order to move on."],
    Lilith: ["Lilith gives you the nerve to be completely honest.", "Lilith stirs up whatever you have been too polite to mention."],
  },
  dayUse: {
    Chiron: ["Tell your story to someone who could use it, or thank a person who once helped you through.", "Do one caring thing for yourself that you would normally do for a friend."],
    "North Node": ["Go where you have been invited, and take the unfamiliar road if you have a choice.", "Write down what you would do if nobody expected anything of you."],
    Lilith: ["Do something exactly your way and don’t explain it.", "Name the thing you have been putting up with, at least to yourself."],
  },
};
