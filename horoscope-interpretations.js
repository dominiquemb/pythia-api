// Pythia's own wording for the yearly horoscopes. horoscope-report.js picks what applies to a chart.

/** What each point in a birth chart stands for, worded to fit inside a sentence. */
const points = {
  Sun: "your confidence and sense of purpose",
  Moon: "your feelings and home life",
  Mercury: "your thinking and conversations",
  Venus: "love and the things you enjoy",
  Mars: "your energy and drive",
  Jupiter: "your hopes and plans for growth",
  Saturn: "your commitments and responsibilities",
  ASC: "the way you show up in the world",
  MC: "your career and public role",
  Uranus: "your need for freedom",
  Neptune: "your ideals",
  Pluto: "your relationship with power and change",
};

/** What a planet does to a part of life: easy contacts, then testing ones. Wordings take turns. */
const verbs = {
  Jupiter: { easy: ["opens up", "gives a lift to", "brings luck to"], hard: ["overstretches", "exaggerates", "asks for restraint in"] },
  Saturn: { easy: ["steadies", "gives lasting shape to", "rewards patience with"], hard: ["tests", "puts pressure on", "asks for honesty about"] },
  Uranus: { easy: ["freshens up", "brings welcome change to", "loosens up"], hard: ["shakes up", "brings surprises to", "unsettles"] },
  Neptune: { easy: ["inspires", "softens", "brings imagination to"], hard: ["blurs", "brings uncertainty to", "clouds"] },
  Pluto: { easy: ["deepens", "gives quiet strength to", "strengthens"], hard: ["transforms", "brings intensity to", "digs deep into"] },
};

/** The full reading for a planet reaching a point in the birth chart. */
const transits = {
  Jupiter: {
    Sun: { easy: "People notice you for the right reasons, and it is easier to believe in yourself. This is a good time to apply, ask, publish or say yes to something a little bigger than you are used to.", hard: "Your confidence is high, possibly higher than the facts support. Enjoy the enthusiasm, but check the cost and the calendar before you promise anything." },
    Moon: { easy: "You feel more at ease with yourself and with the people closest to you. Family news is often good, and generosity comes back to you.", hard: "Feelings run large. You may eat, spend or give more than you meant to, so be as kind to your limits as you are to other people." },
    Mercury: { easy: "Ideas flow and conversations go somewhere. It is a fine time to study, write, teach, negotiate or plan a trip.", hard: "You have so many ideas that the details slip past you. Read the small print, and finish one thing before you announce the next." },
    Venus: { easy: "Affection, invitations and small pleasures come more easily. If you are single you may meet someone warm, and if you are not, it is a lovely time to enjoy each other.", hard: "It is easy to overindulge or to say yes just to be liked. Treat yourself, but decide the budget first." },
    Mars: { easy: "Your effort pays off quickly now. Start the project, train for the race, or go after what you want while your courage is high.", hard: "You have more energy than direction. Pick one goal, or you may take on three and exhaust yourself." },
    Jupiter: { easy: "Your outlook brightens and new openings appear. Think about where you want to be in a few years, because what you start now can grow with you.", hard: "You may feel restless, or impatient that life is not bigger yet. Adjust the plan rather than throwing it out." },
    Saturn: { easy: "Something you have worked at patiently gets easier. Good advice, a helpful person in authority or a sensible opening can move a long project forward.", hard: "Part of you wants to expand and part of you wants to be careful. Both are right, so grow in steps you can afford." },
    ASC: { easy: "You come across as warm and open, and people respond in kind. New contacts made now tend to be useful as well as friendly.", hard: "You may promise other people more time than you really have. Be generous, and leave some of the week for yourself." },
    MC: { easy: "Your work gets noticed. This is one of the better times for a promotion, a launch or a conversation about where you are heading.", hard: "Ambition and home life pull in different directions. Success is available, but look at what it asks of the people around you." },
  },
  Saturn: {
    Sun: { easy: "You feel capable and grown-up. Steady effort is noticed, and people in charge are inclined to trust you with more.", hard: "Life asks you to prove something, and energy can feel lower than usual. Cut back to what truly matters and do that well. What you get through now becomes a lasting strength." },
    Moon: { easy: "You handle your feelings calmly, and it is a good time to put a home or family matter in order. Quiet reliability means a lot to someone now.", hard: "You may feel lonelier or more serious than usual, or carry more for your family. Ask for company and practical help rather than waiting for people to guess." },
    Mercury: { easy: "Your concentration is excellent. Use it for study, contracts, planning or the difficult document you have been putting off.", hard: "Worries can go round in circles, and messages may be delayed. Write things down, take one decision at a time and get a second opinion." },
    Venus: { easy: "Relationships become more solid. Promises made now tend to be kept, and sensible choices about money hold up well.", hard: "A relationship or a money matter needs an honest look. Affection may feel scarcer for a while, but what is real gets clearer and what lasts gets stronger." },
    Mars: { easy: "You can work hard without burning out. Long, disciplined projects go well, especially the physical kind.", hard: "It can feel like driving with the brake on. Forcing things makes it worse, so slow down, rest properly and deal with one obstacle at a time." },
    Jupiter: { easy: "Hope meets realism, which is a productive mixture. Plans with a budget and a timetable have a very good chance.", hard: "An opportunity may be slower or smaller than you hoped. Trim the plan to what is realistic, and it can still work." },
    Saturn: { easy: "What you built years ago holds up, and you can add to it. Experience counts for a lot now.", hard: "This is a checkpoint that comes about every seven years. You see which commitments still fit and which you have outgrown, and it is a good time to rebuild one of them on better terms." },
    ASC: { easy: "People see you as steady and serious, and that opens doors. Good habits started now are easier to keep.", hard: "You may feel more tired or more alone with your responsibilities. Simplify, set clear limits, and let the relationships that take without giving fade a little." },
    MC: { easy: "Your reputation grows through reliability. A structured step at work, such as a new duty or qualification, is well timed.", hard: "Work or a public role asks more of you, and shortcuts don’t hold. Finish what you owe, be clear about what you can carry, and the results will stand for years." },
  },
  Uranus: {
    Sun: { easy: "You are ready to be more yourself, and life makes room for it. Experiments, new company and a change of routine do you good.", hard: "Something about the way you live no longer fits, and you may feel an urgent need for change. Change it on purpose, one piece at a time, before restlessness does it for you." },
    Moon: { easy: "A change at home or in your habits feels like fresh air. You may understand an old feeling in a new way.", hard: "Moods and home arrangements can change without much warning. Keep some parts of the week predictable, and don’t make a permanent decision on a turbulent day." },
    Mercury: { easy: "Your mind is quick and original. Learn something unusual, try a new tool or say the idea you thought was too odd.", hard: "Your thoughts race and plans change at short notice. Leave gaps in your calendar, back up your work and give sleep a real chance." },
    Venus: { easy: "Attraction and friendship feel lively. You may meet someone different from your usual type, or find a new playfulness with someone you know well.", hard: "A relationship may need more space or more excitement. Sudden attractions are vivid but not always lasting, so give them time before you rearrange your life." },
    Mars: { easy: "You are braver and more inventive than usual. It is a good time to do things your own way and to try a new kind of exercise.", hard: "Impatience is the risk now. Slow down when you drive, use tools or answer a provoking message, and put the extra energy into something physical." },
    Jupiter: { easy: "Lucky turns come from unexpected places. Say yes to the invitation you hadn’t planned for.", hard: "The wish to break free can lead to a big gamble. Try the smaller version first." },
    Saturn: { easy: "You can update an old structure without tearing it down. Modernising the way you work or live goes surprisingly smoothly.", hard: "The old way and the new way argue with each other. Keep what still protects you and let one outdated rule go." },
    ASC: { easy: "You try out a new side of yourself and people like it. A change of look, circle or setting feels natural.", hard: "You are less willing to play a part, and people close to you may be surprised. Tell them what is changing, so they don’t have to guess." },
    MC: { easy: "Your work can take an interesting turn, perhaps through technology, independence or an unusual contact.", hard: "Your direction may change suddenly, through your own choice or someone else’s. Keep your options and your savings in good order, and treat surprises as information." },
    Uranus: { easy: "You feel free to update your life without a crisis. A long-held wish for more independence finds a practical form.", hard: "This is one of life’s natural turning points, when most people your age ask whether they are living their own life. The question is worth taking seriously, and so is taking your time with the answer." },
  },
  Neptune: {
    Sun: { easy: "Your imagination and compassion are strong. Creative, spiritual or helping work brings real satisfaction.", hard: "You may feel less certain of who you are or what you want. It is a phase and not a verdict, so rest more, avoid big promises and let a new picture form slowly." },
    Moon: { easy: "You are sensitive in a good way, and closeness comes naturally. Music, water, art and quiet are good for you.", hard: "You pick up everyone’s mood, and it can be hard to know which feelings are yours. Time alone helps, and so do people who tell you things plainly." },
    Mercury: { easy: "Words, music and images come easily, and your intuition is worth listening to. Write down your dreams and ideas.", hard: "Details slip and misunderstandings are common. Confirm dates and sums, get agreements in writing and be careful with offers that sound too good." },
    Venus: { easy: "There is tenderness and romance around you. It is a beautiful time for love, art and forgiveness.", hard: "You may fall for a dream more than a person, or give money away too easily. Enjoy the romance, and look at what people do as well as what they say." },
    Mars: { easy: "You get further by going gently than by pushing. Dance, swimming, creative work and helping someone all suit your energy.", hard: "Your motivation comes and goes, and effort may not land where you aimed it. Lower the pressure, look after your sleep and avoid quarrels with no clear subject." },
    Jupiter: { easy: "Your faith in life grows, and generosity feels natural. Travel, study or a cause you believe in can move you.", hard: "Optimism can hide the facts. Dream freely, but ask a practical friend to look at the numbers." },
    Saturn: { easy: "A dream becomes something you can really build. Give it a little time every week.", hard: "Something you relied on feels less solid, or a duty has lost its meaning. Let it soften, and keep the parts that still matter to you." },
    ASC: { easy: "You come across as gentle and a little magical, and people open up to you.", hard: "Your boundaries are thinner than usual, and other people may see what they want to see in you. Say clearly who you are and what you can give." },
    MC: { easy: "Your work benefits from imagination and empathy. A role with more meaning may attract you.", hard: "Your direction can feel foggy for a while. Keep doing the reliable things, and wait for clearer weather before a dramatic career move." },
    Neptune: { easy: "Your ideals and your life agree with each other a little more. It is a quietly inspiring time.", hard: "This slow turning point usually comes around the age of forty. An old dream may fade so that a truer one can take its place, and a little confusion on the way is normal." },
  },
  Pluto: {
    Sun: { easy: "You have more staying power and influence than you may realise. It is a good time to take charge of something important.", hard: "You are outgrowing an old version of yourself, and that can feel intense. Power struggles are possible, so choose which ones deserve you and let the rest pass." },
    Moon: { easy: "You can look at old feelings with courage and come out lighter. A deep conversation with family can heal something.", hard: "Strong feelings come up, sometimes about family or the past. They are asking to be understood rather than buried, and a trusted friend or counsellor can help." },
    Mercury: { easy: "You see through to the heart of things. Research, strategy and honest conversations go very well.", hard: "Thoughts can become fixed on one subject, and words carry more force than you intend. Look for the truth without needing to win." },
    Venus: { easy: "Love deepens. A relationship can become more honest and more devoted, and your taste and values get clearer.", hard: "Attraction and jealousy are both stronger. Relationships change through honesty, and one that depends on control may reach its limit." },
    Mars: { easy: "Your determination is remarkable. A demanding goal is within reach if you keep going steadily.", hard: "Anger or ambition can run very hot. Use it on hard work or exercise, and walk away from fights about who is in charge." },
    Jupiter: { easy: "Resources and influence can grow. A serious ambition finds support.", hard: "The wish for more can take over. Success is possible, but keep your principles in view." },
    Saturn: { easy: "You can rebuild something from the ground up, and your patience is strong enough for it.", hard: "An old structure is under heavy pressure. Protect your energy, give up what is truly finished and rebuild slowly." },
    ASC: { easy: "People sense your strength and trust it. A real change in how you live or present yourself goes deep.", hard: "You are changing in a way other people can feel, and close relationships have to adjust. Be direct, and don’t get drawn into anyone’s game of control." },
    MC: { easy: "You can gain real influence in your work, especially behind the scenes.", hard: "Your career or public role is being remade. Something may end to make room, so aim for the work that you would still choose if nobody were watching." },
    Pluto: { easy: "You make peace with a part of your past, and it gives you strength.", hard: "This is a generational turning point about control and letting go. What you release now stops using up your energy." },
  },
};

/** The same readings in a few words, to use inside a sentence: easy contacts, then testing ones. */
const briefs = {
  Jupiter: {
    Sun: { easy: "people notice you for the right reasons", hard: "your confidence can run ahead of the facts" },
    Moon: { easy: "you feel more at home with yourself and your family", hard: "you may give, spend or eat more than you meant to" },
    Mercury: { easy: "ideas flow and conversations go somewhere", hard: "you have so many ideas that details slip past you" },
    Venus: { easy: "affection and invitations come easily", hard: "it is tempting to overindulge or to say yes just to be liked" },
    Mars: { easy: "your effort pays off quickly", hard: "you have more energy than direction" },
    Jupiter: { easy: "new openings appear and your outlook brightens", hard: "you may feel impatient that life is not bigger yet" },
    Saturn: { easy: "a long project gets easier", hard: "you are torn between expanding and being careful" },
    ASC: { easy: "you come across as warm and new contacts are friendly", hard: "you may promise people more time than you have" },
    MC: { easy: "your work gets noticed", hard: "ambition and home life pull in different directions" },
  },
  Saturn: {
    Sun: { easy: "steady effort earns you trust", hard: "you have something to prove, and less energy to do it with" },
    Moon: { easy: "you handle feelings calmly and can put a family matter in order", hard: "you may feel lonelier, or carry more for your family" },
    Mercury: { easy: "your concentration is excellent", hard: "worries can go round in circles and replies are slow" },
    Venus: { easy: "promises between people tend to hold", hard: "a relationship or a money matter needs an honest look" },
    Mars: { easy: "you can work hard without burning out", hard: "it can feel like driving with the brake on" },
    Jupiter: { easy: "a realistic plan has a very good chance", hard: "an opportunity may be slower or smaller than you hoped" },
    Saturn: { easy: "what you built years ago holds up", hard: "you see which commitments still fit you and which you have outgrown" },
    ASC: { easy: "people see you as steady and take you seriously", hard: "you may feel tired or alone with your responsibilities" },
    MC: { easy: "your reputation grows through reliability", hard: "work asks more of you and shortcuts don’t hold" },
  },
  Uranus: {
    Sun: { easy: "there is room to be more yourself", hard: "something about the way you live no longer fits" },
    Moon: { easy: "a change at home feels like fresh air", hard: "moods and home arrangements can change without warning" },
    Mercury: { easy: "your mind is quick and original", hard: "your thoughts race and plans change at short notice" },
    Venus: { easy: "attraction and friendship feel lively", hard: "a relationship may need more space or more excitement" },
    Mars: { easy: "you are braver and more inventive than usual", hard: "impatience can trip you up" },
    Jupiter: { easy: "luck comes from an unexpected direction", hard: "the wish to break free can tempt you into a gamble" },
    Saturn: { easy: "you can modernise something old without a fight", hard: "your old way and your new way argue with each other" },
    ASC: { easy: "you try out a new side of yourself", hard: "you are less willing to play a part for other people" },
    MC: { easy: "your work can take an interesting turn", hard: "your direction at work may change suddenly" },
    Uranus: { easy: "a wish for more independence finds a practical form", hard: "you may ask whether you are living your own life" },
  },
  Neptune: {
    Sun: { easy: "your imagination and compassion are strong", hard: "you may feel less certain of what you want" },
    Moon: { easy: "closeness comes naturally", hard: "you pick up everyone else’s mood" },
    Mercury: { easy: "words, music and images come easily", hard: "misunderstandings are common, so confirm the details" },
    Venus: { easy: "there is tenderness and romance around you", hard: "you may fall for a dream more than a person" },
    Mars: { easy: "you get further by going gently than by pushing", hard: "your motivation comes and goes" },
    Jupiter: { easy: "generosity and faith in life come easily", hard: "optimism can hide the facts" },
    Saturn: { easy: "a dream becomes something you can build", hard: "something you relied on feels less solid" },
    ASC: { easy: "people open up to you", hard: "your boundaries are thinner than usual" },
    MC: { easy: "you want more meaning in your work, and can find it", hard: "your direction at work can feel foggy" },
    Neptune: { easy: "your ideals and your daily life agree a little more", hard: "an old dream may fade to make room for a truer one" },
  },
  Pluto: {
    Sun: { easy: "you have more staying power than you realise", hard: "you are outgrowing an old version of yourself" },
    Moon: { easy: "you can look at old feelings with courage", hard: "strong feelings about family or the past come up" },
    Mercury: { easy: "you see through to the heart of things", hard: "one subject can take over your thoughts" },
    Venus: { easy: "love becomes more honest and more devoted", hard: "attraction and jealousy are both stronger" },
    Mars: { easy: "your determination is remarkable", hard: "anger or ambition can run hot" },
    Jupiter: { easy: "a serious ambition finds support", hard: "the wish for more can take over" },
    Saturn: { easy: "you have the patience to rebuild something properly", hard: "an old structure is under heavy pressure" },
    ASC: { easy: "people sense your strength and trust it", hard: "you are changing in a way other people can feel" },
    MC: { easy: "your influence at work grows quietly", hard: "your career is being remade" },
    Pluto: { easy: "you make peace with a part of your past", hard: "old questions about control and letting go come back" },
  },
};

/** One entry per house: the year it colours, what the slower planets do there, and what a month there is like. */
const houses = {
  1: {
    year: "This is a year about you. Your appearance, your health habits and the way you introduce yourself to the world all get a fresh start, and other people’s expectations count for less. It begins a new twelve-year round, so small beginnings matter.",
    Jupiter: "You grow in confidence, and people are glad to see you coming. It is a generous time to begin something in your own name.",
    Saturn: "You are asked to take yourself seriously. Better routines, clearer limits and a little more independence are worth the effort.",
    sun: "You are in the spotlight this month, and your energy is easier to find. Put your own plans first for once.",
    new: "start something in your own name", full: "shows you how much you have changed, and who has noticed",
    Mars: "you are bolder and quicker, and also quicker to anger",
  },
  2: {
    year: "This is a year about money, belongings and self-worth. You look at what you earn, what you spend and what makes you feel secure. Building slowly works better than one big win.",
    Jupiter: "Your income or resources have room to grow. Ask for the better rate, and save part of anything extra.",
    Saturn: "Money needs a plan. A careful budget now takes away a worry that has been following you around.",
    sun: "Practical matters come first this month. Look at your budget, use what you own and finish work that pays.",
    new: "set one clear money goal", full: "makes it obvious what is worth paying for",
    Mars: "you work hard for your money and may spend it just as fast",
  },
  3: {
    year: "This is a year of conversations, learning and short journeys. Brothers, sisters, neighbours and everyday contacts play a bigger part, and what you write or say can change your direction.",
    Jupiter: "Learning and communication go well. A course, a book, a piece of writing or a talk with a neighbour can open a door.",
    Saturn: "Your words carry weight, so choose them. It is a good time to learn something properly rather than quickly.",
    sun: "This is a busy, talkative month. Answer the messages, visit someone nearby and follow your curiosity.",
    new: "begin a course, or send the message you keep drafting", full: "brings an answer or a piece of news",
    Mars: "you say what you think, so watch your tone",
  },
  4: {
    year: "This is a year about home, family and foundations. You may move, repair, settle or look at where you come from. It is a private year in some ways, and what you build now supports what comes later.",
    Jupiter: "Home gets bigger or happier. Moving, welcoming someone or making peace with family is favoured.",
    Saturn: "A home or family matter needs patience and practical care. Fix the foundations before you decorate.",
    sun: "Home needs you this month. Rest, repairs and time with family do more for you than going out.",
    new: "change something at home", full: "brings a family matter or a feeling to the surface",
    Mars: "there is a lot to do at home, and tempers can be shorter there",
  },
  5: {
    year: "This is a year for joy, creativity, romance and children. Life asks you to play a little more and to make things because you love them. Being seen gets easier with practice.",
    Jupiter: "Fun, romance and creative work are blessed. Say yes to whatever makes you feel alive.",
    Saturn: "You take your creative side seriously. Love and play need a little scheduling now, and they reward it.",
    sun: "There is room for pleasure this month. Make something, flirt, play or spend time with children.",
    new: "begin something creative, just for the joy of it", full: "brings a romance or a creative project to a high point",
    Mars: "passion is strong, in love as well as in play",
  },
  6: {
    year: "This is a year about daily work, health habits and being useful. Small routines matter more than big gestures, and a better system can change how your whole week feels.",
    Jupiter: "Daily life improves. Helpful colleagues, a better job routine or a health habit that sticks are all possible.",
    Saturn: "Your routine needs attention. Take rest as seriously as work, and don’t carry everyone else’s tasks.",
    sun: "This is a month for getting organised. Clear the list, book the check-up and make your days run better.",
    new: "start one small daily habit", full: "shows which task or habit has to go",
    Mars: "you get a lot done, as long as you take breaks",
  },
  7: {
    year: "This is a year about partnership. A partner, a close friend, a client or even a rival brings the important lessons, and decisions are better made together. Relationships may begin, deepen or be redefined.",
    Jupiter: "Other people bring you luck. A partnership can begin or improve, and good advice comes from someone who knows you.",
    Saturn: "Relationships get serious. The solid ones become stronger, and the uneven ones need a fair conversation.",
    sun: "Other people are at the centre of this month. Meet halfway, ask for advice and give someone your full attention.",
    new: "begin a new chapter with someone", full: "makes clear what you and another person each need",
    Mars: "relationships are livelier, and disagreements come out into the open",
  },
  8: {
    year: "This is a year about shared money, trust and letting go. Debts, inheritances, taxes or a partner’s finances may need attention, and so may an old feeling you are ready to put down.",
    Jupiter: "Support can reach you through other people’s resources, such as a loan, a grant or a generous partner. Intimacy deepens too.",
    Saturn: "Shared money and old debts need sorting out. It is unglamorous work, and a great relief when it is done.",
    sun: "This is a quieter, deeper month. Settle a bill, clear out something old and talk about what usually stays unsaid.",
    new: "deal with a debt or an old worry", full: "helps you let something go",
    Mars: "strong feelings drive you, especially around trust and shared money",
  },
  9: {
    year: "This is a year for travel, study and bigger questions. You want to see further than your usual world, and a journey, a teacher or a new belief can change your mind about something important.",
    Jupiter: "Travel, study and publishing are favoured. Your world gets wider, and so does your thinking.",
    Saturn: "You test what you believe. Long study or a well-planned journey pays off, even if it is slow.",
    sun: "You need a wider horizon this month. Travel, read, or spend time with someone who sees life differently.",
    new: "plan a trip or sign up to learn something", full: "gives you the bigger picture",
    Mars: "you are ready to travel, debate and defend what you believe",
  },
  10: {
    year: "This is a year about career, reputation and direction. You are more visible, so what you do in public counts. It is a good time to aim for the role you want to be known for.",
    Jupiter: "Your career has a following wind. Recognition, a better role or a mentor can move you up.",
    Saturn: "Your work asks for your best. Responsibility grows, and so does respect, if you don’t take on everything at once.",
    sun: "Work and reputation come first this month. Show what you have done, and talk to the people who make decisions.",
    new: "take a first step toward a career goal", full: "brings something at work to completion",
    Mars: "you are ambitious and hard to ignore at work",
  },
  11: {
    year: "This is a year about friends, groups and hopes for the future. You find out who your people are. Joining something can matter as much as achieving something.",
    Jupiter: "Friends and groups bring good fortune. Somebody you know can introduce you to somebody you need.",
    Saturn: "Your circle gets smaller and truer. Give your time to the friends and causes that will still matter in ten years.",
    sun: "Friends and future plans take the lead this month. Accept the invitation, and talk about what you hope for.",
    new: "join a group or name a wish out loud", full: "shows you who your friends are",
    Mars: "you put your energy into a group or a cause, and may argue with a friend",
  },
  12: {
    year: "This is a year for rest, reflection and finishing. Much of what happens is private, and you may need more sleep and solitude than usual. It closes a twelve-year round, so leave space for what comes next.",
    Jupiter: "Help arrives quietly, sometimes from places you can’t see. Rest, spiritual practice and kindness all do you good.",
    Saturn: "You carry something privately. Share it with someone you trust, and give yourself regular time alone to recover.",
    sun: "Slow down this month. Sleep, reflect and finish old business before you begin anything new.",
    new: "make time for rest and quiet", full: "brings a private feeling into the open",
    Mars: "your energy works behind the scenes, so rest more and don’t swallow your anger",
  },
};

/** What the planet in charge of the year brings with it. */
const rulers = {
  Sun: "The Sun is in charge, so visibility, pride and leadership are part of the story.",
  Moon: "The Moon is in charge, so feelings, family and changing routines are part of the story.",
  Mercury: "Mercury is in charge, so messages, study, trade and quick decisions are part of the story.",
  Venus: "Venus is in charge, so love, friendship, beauty and money are part of the story.",
  Mars: "Mars is in charge, so effort, courage and the occasional argument are part of the story.",
  Jupiter: "Jupiter is in charge, so growth, generosity and good openings are part of the story.",
  Saturn: "Saturn is in charge, so responsibility, patience and lasting results are part of the story.",
};

/** The emotional tone, from the Moon’s sign on the birthday or by slow progression. */
const moods = {
  Aries: "impatient for something new and ready to act on your own", Taurus: "in need of comfort, calm and things you can rely on",
  Gemini: "curious, talkative and easily bored", Cancer: "tender, protective and close to home",
  Leo: "warm, proud and hungry for appreciation", Virgo: "thoughtful, useful and a little self-critical",
  Libra: "happiest in good company and uneasy with conflict", Scorpio: "private, intense and unwilling to settle for half-truths",
  Sagittarius: "hopeful, restless and in need of space", Capricorn: "serious, capable and careful about showing what you feel",
  Aquarius: "independent and more drawn to friends and ideas than to drama", Pisces: "sensitive, dreamy and easily moved",
};

/** The slowest planets stay in one part of life for years. */
const background = {
  Uranus: "Uranus keeps bringing change to", Neptune: "Neptune is slowly dissolving old certainties about", Pluto: "Pluto is working a deep, gradual change in",
};

const retrogrades = {
  Mercury: ["Expect delays and mixed messages, and use the time to revise, repair and get back in touch.", "Check bookings, back up your files and reread anything you sign.", "It is a better time for finishing and correcting than for launching."],
  Venus: ["Old feelings or an old friend may return. Take your time with new romances and expensive purchases."],
  Mars: ["Progress can feel slow and old frustrations come back. Rethink your approach instead of pushing harder."],
};

const glossary = [
  ["Transit", "a planet in today’s sky reaching a sensitive place in your birth chart. The slower the planet, the longer and deeper the effect."],
  ["House", "one of twelve parts of life, such as home, money or partnership, counted from the sign that was rising when you were born."],
  ["Year ruler", "the planet that looks after your year. It changes on each birthday, as a different part of your chart takes its turn."],
  ["Retrograde", "a stretch when a planet appears to move backwards, traditionally a time to review."],
  ["Eclipse", "a new or full moon that lines up exactly with the Sun and Earth. Astrologers read it as a stronger turning point than an ordinary moon."],
  ["Progressed Moon", "a slow, symbolic Moon that changes sign about every two and a half years and describes your inner weather."],
];

/** The quick planets reaching a point in the birth chart: easy contacts, then testing ones. */
const quick = {
  Sun: {
    Sun: ["you feel like yourself, and other people notice", "you may want recognition more than advice"], Moon: ["you feel at ease with the people close to you", "what you want and what you feel don’t quite agree"],
    Mercury: ["you explain yourself well", "you may take a remark too personally"], Venus: ["you are good company and easy to like", "you want treats and compliments, so keep an eye on spending"],
    Mars: ["you have energy to spare", "someone may test your patience"], Jupiter: ["a generous mood opens a door", "it is easy to overdo things"],
    Saturn: ["patient work gets noticed", "a duty weighs a little more than usual"], ASC: ["you make a strong first impression", "other people’s needs compete with yours"], MC: ["your work is in the spotlight", "work and private life want you at the same time"],
  },
  Mercury: {
    Sun: ["it is easy to say what you mean", "too many opinions can wear you out"], Moon: ["you can put a feeling into words", "a worry may talk louder than it should"],
    Mercury: ["your thinking is quick and clear", "messages can cross, so check them twice"], Venus: ["a kind message goes a long way", "small talk can hide what really needs saying"],
    Mars: ["you argue your case well", "words come out sharper than you intend"], Jupiter: ["good news or a good idea arrives", "you may promise more than you can deliver"],
    Saturn: ["you can finish the paperwork", "an answer may be slow or strict"], ASC: ["people want to talk to you", "a conversation needs more listening than usual"], MC: ["a talk about work goes well", "a decision at work needs a second look"],
  },
  Venus: {
    Sun: ["affection and compliments come your way", "pleasing everyone gets tiring"], Moon: ["home and company feel warm", "you may want more reassurance than usual"],
    Mercury: ["charming words come easily", "you may smooth over something that needs saying"], Venus: ["love and pleasure are easy to find", "your taste and your budget disagree"],
    Mars: ["attraction is strong", "desire and patience pull in different directions"], Jupiter: ["there is something to celebrate", "one treat leads to another"],
    Saturn: ["loyalty means more than excitement", "someone may seem distant, so don’t assume the worst"], ASC: ["you look good and feel welcome", "a compromise with someone close is needed"], MC: ["people at work warm to you", "it is hard to please both your boss and your loved ones"],
  },
  Mars: {
    Sun: ["you get things done", "tempers are short, including yours"], Moon: ["you stand up for the people you love", "feelings can boil over at home"],
    Mercury: ["you decide quickly and well", "arguments start easily, so count to ten"], Venus: ["you go after what you like", "passion and irritation sit close together"],
    Mars: ["your energy is high and well aimed", "frustration needs a physical outlet"], Jupiter: ["a bold move pays off", "you may take on too much at once"],
    Saturn: ["steady effort beats a tough task", "progress feels blocked, so work around it"], ASC: ["you are brave and direct", "you may push, or feel pushed"], MC: ["you can win something at work", "a clash over who decides is possible"],
  },
};
// Chiron, the North Node and Lilith have a file of their own.
const seekers = require("./horoscope-seekers");
Object.assign(points, seekers.points);
Object.assign(verbs, seekers.verbs);
Object.assign(transits, seekers.transits);
Object.assign(briefs, seekers.briefs);

module.exports = { points, verbs, transits, briefs, quick, houses, rulers, moods, background, retrogrades, glossary };
