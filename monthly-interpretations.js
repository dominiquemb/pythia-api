// Pythia's own wording for the fuller parts of the monthly horoscope. monthly-horoscope.js picks what applies to a chart.

/** Venus by house: the same weather for someone single and for someone in a relationship. */
const love = {
  1: "If you are single, you don’t have to chase anyone. If you are with someone, say what you would enjoy instead of waiting for them to guess.",
  2: "If you are single, look for someone whose words and actions match. If you are with someone, a calm talk about money can bring you closer.",
  3: "If you are single, reply to the message you have been leaving open. If you are with someone, a walk and a proper chat will do more than an expensive evening.",
  4: "If you are single, someone from your past or your home town may be on your mind. If you are with someone, make one corner of your home nicer together.",
  5: "If you are single, go where people are having fun. If you are with someone, do something you used to do when you first met.",
  6: "If you are single, look twice at the person who is always helpful. If you are with someone, take over a chore they dislike.",
  7: "If you are single, you may meet someone who is ready for more than a few dates. If you are with someone, this is a good time to talk about the next step.",
  8: "If you are single, go slowly with someone who makes you feel a lot very quickly. If you are with someone, honesty about a fear or a wish brings real trust.",
  9: "If you are single, a class or a journey is a better place to meet someone than your usual spots. If you are with someone, plan somewhere new to go together.",
  10: "If you are single, someone may notice you while you are doing what you are good at. If you are with someone, tell them about your ambitions and ask about theirs.",
  11: "If you are single, let friends introduce you. If you are with someone, spend an evening with other people and see each other through their eyes.",
  12: "If you are single, there is no hurry, and a little time alone will show you what you want. If you are with someone, switch off the phones and be quiet together.",
};

/** Mars by house: where the energy goes and how to use it. */
const drive = {
  1: "Start the thing you have been hesitating over, and use exercise to burn off impatience. Slow down when you drive, cook or handle tools.",
  2: "Go after the raise, the sale or the extra hours. Wait a day before any large purchase, because wanting it now is not the same as needing it.",
  3: "This is good energy for studying, writing and sorting out paperwork. Reread a heated message before you send it, or save it until morning.",
  4: "Put the energy into cleaning, moving furniture or fixing what is broken. If an old family argument starts again, step outside before you answer.",
  5: "Give it to a hobby, a sport or a creative project that makes you lose track of time. Competition is fun as long as everyone is still enjoying it.",
  6: "Tackle the hardest task early in the day. Your body will tell you when it has had enough, so listen the first time.",
  7: "Say what bothers you while it is still small. You work well with a partner who pushes back, provided you both stay fair.",
  8: "Use the determination to pay something off or finish something difficult. If jealousy or suspicion appears, ask a question before you decide what is true.",
  9: "Book the trip, sign up for the course or make your case. Remember that people can disagree with you and still be on your side.",
  10: "Take on the task that shows what you can do. Choose one goal, because fighting on every front makes people defensive.",
  11: "Organise the event, lead the project or get the group moving. Leave room for others to do it their own way.",
  12: "Finish things quietly and don’t expect applause yet. If you feel irritable for no clear reason, you probably need sleep.",
};

/** Money (houses 2 and 8) and work (houses 6 and 10), by the planet passing through. */
const work = {
  2: {
    Sun: "it is easier to see what your time is worth. Check what you charge or earn against what others do.",
    Mercury: "the details of money are worth your attention. Compare, negotiate and cancel the subscription you forgot about.",
    Venus: "money comes more easily and also leaves more easily. Buy one thing you will love for years instead of five you won’t.",
    Mars: "you are ready to work harder for more. Turn that into one clear request or one extra source of income.",
  },
  6: {
    Sun: "your daily work asks for order. Improve one part of your routine and the rest of the week gets lighter.",
    Mercury: "lists, emails and appointments are easier to get through. Write down how you do things so that others can help.",
    Venus: "the atmosphere with colleagues improves. Make your workplace more pleasant and thank someone who usually goes unnoticed.",
    Mars: "you can get through a surprising amount of work. Set a time to stop each day, and keep to it.",
  },
  8: {
    Sun: "shared money comes into view. Look at loans, taxes, insurance or whatever you split with someone else.",
    Mercury: "it is a good time to ask questions about a bill, a contract or a debt. Get the answer in writing.",
    Venus: "someone may be generous with you, or a shared cost may be settled kindly. Say thank you, and be clear about whether it is a gift or a loan.",
    Mars: "you want a money matter dealt with now. Push for a solution, but don’t sign because you are tired of waiting.",
  },
  10: {
    Sun: "people in charge are paying attention. Let them see finished work, and mention what you would like to do next.",
    Mercury: "meetings, interviews and presentations go well when you prepare. Lead with your main point.",
    Venus: "you are well liked at work, which helps with requests and introductions. Ask while the mood is good.",
    Mars: "you are pushing for progress in your career. Aim that force at the work itself and not at a rival.",
  },
};
const quietWork = "None of the quicker planets crosses the money or work parts of your chart this month. That usually means things carry on as they are, which makes it a calm time to tidy your accounts and prepare what you want to ask for later.";

/** The two moons: what to begin at the new one, and what to look at or finish at the full one. */
const newMoon = {
  1: "Think about how you want to feel and be seen over the next six months. A haircut, a new habit or a plain decision about yourself is enough to mark it.",
  2: "Write down one amount you want to save, earn or pay off, and take the first small step the same week.",
  3: "Pick one thing you would like to learn, and give it fifteen minutes a day. A conversation you begin now may continue for months.",
  4: "Choose one room, one habit at home or one family tie that you want to improve. Start small enough to finish by the weekend.",
  5: "Make time for something that has no purpose except joy. If you hope for romance or have an idea to create, give it its first hour now.",
  6: "Choose a habit so easy that you can’t fail, and attach it to something you already do every day.",
  7: "Tell someone what you would like more of between you. If you are looking for a partner, in love or in business, let people know.",
  8: "List what you owe, what you are owed and what you are still carrying around. Deal with the smallest item first.",
  9: "Look up dates and prices, even if the trip or the course is still a dream. A plan on paper starts to feel possible.",
  10: "Decide what you would like to be known for a year from now, and tell one person who can help.",
  11: "Go to one gathering you would normally skip. A hope you say aloud is easier for friends to help with.",
  12: "Keep an evening free and go to bed early. What you decide in silence now will be clearer in a few weeks.",
};
const fullMoon = {
  1: "You may feel more emotional and more visible than usual. Notice what you no longer want to apologise for.",
  2: "A payment, a purchase or a question of value reaches its conclusion. Look honestly at what you spend to cheer yourself up.",
  3: "A conversation you started a while ago reaches its point. Listen for what is really being said before you reply.",
  4: "Feelings at home are close to the surface, and that is not a bad thing. Say the kind thing as well as the true thing.",
  5: "Someone’s feelings become clear, possibly your own. If you have made something, this is the moment to show it.",
  6: "Your body or your diary may tell you that something is too much. Take one task off the list and don’t replace it.",
  7: "Balance is the question here, between giving and asking. An honest talk now can clear up months of guessing.",
  8: "Strong feelings pass through and leave you lighter. A debt, a secret or an old grudge may be ready to go.",
  9: "News from far away, a result or a change of mind puts things in perspective. Ask yourself whether you still believe what you used to.",
  10: "Something you have worked on is seen by the people who matter. If it is praise, accept it without making a joke of it.",
  11: "A friendship or a group shows its true colours. Keep the people who are happy for you when things go well.",
  12: "Tears, dreams or sudden tiredness can be a form of relief. Don’t plan too much around this day.",
};

/** What to do with each quick contact: when it is easy, then when it is testing. */
const tips = {
  Sun: {
    Sun: ["Do something that is entirely your own choice.", "Ask yourself whose approval you are after."], Moon: ["Spend the evening with people you don’t have to impress.", "Choose the smaller plan if you are torn."],
    Mercury: ["Make the call or give the explanation you have been putting off.", "Ask what the other person meant before you answer."], Venus: ["Invite someone, or accept when they invite you.", "Set a limit before you go shopping."],
    Mars: ["Use it for exercise or for the job that needs muscle.", "Let the small provocation pass."], Jupiter: ["Ask for a little more than you normally would.", "Stop while you are still enjoying it."],
    Saturn: ["Finish something that has been waiting for a careful hand.", "Do the dull part first and the day improves."], ASC: ["Good for introductions, interviews and first dates.", "Agree to help with one thing, and only one."], MC: ["Speak up in the meeting.", "Tell both sides early what you can manage."],
  },
  Mercury: {
    Sun: ["Put your idea into one sentence and share it.", "Turn off notifications for an hour or two."], Moon: ["Tell someone how you are, truthfully.", "Write the worry down and look at it again tomorrow."],
    Mercury: ["Do the reading, the form or the difficult email now.", "Confirm the time and the place."], Venus: ["Send the thank you, or the compliment you were too shy to make.", "Be friendly, and still say the important part."],
    Mars: ["Negotiate or stand up for an idea.", "Wait an hour before you press send."], Jupiter: ["Share your plan with someone who thinks big.", "Read the terms before you say yes."],
    Saturn: ["Sit down with the documents and get them out of the way.", "Take the answer as information and not as a judgement."], ASC: ["Start a conversation with someone new.", "Let the other person finish."], MC: ["Raise the subject with whoever can decide.", "Sleep on it, and ask for the figures."],
  },
  Venus: {
    Sun: ["Take the compliment and enjoy it.", "Say no to one invitation without a long excuse."], Moon: ["Cook something good and share it.", "Ask for the hug instead of hinting."],
    Mercury: ["Write the message you want someone to keep.", "Say the awkward thing gently."], Venus: ["Make a date, with someone else or with yourself.", "Leave it in the basket overnight."],
    Mars: ["Make the first move.", "Don’t read too much into one unanswered message."], Jupiter: ["Celebrate, even if the reason is small.", "Enjoy the first one properly."],
    Saturn: ["Call the friend who has always been there.", "Give them a few days, then ask kindly."], ASC: ["Wear the thing you have been saving.", "Look for an answer that suits you both."], MC: ["Ask for the favour, or thank a colleague in front of others.", "Protect one evening for the people at home."],
  },
  Mars: {
    Sun: ["Begin with the task that frightens you a little.", "Take a walk before you respond."], Moon: ["Do something practical for someone you care about.", "Eat, rest, and talk about it afterwards."],
    Mercury: ["Settle the question and move on.", "You don’t have to win this one."], Venus: ["Tell someone you like them.", "If you snap, apologise quickly."],
    Mars: ["Train, build or clear out the garage.", "Run, swim or scrub something."], Jupiter: ["Take the chance you have already thought through.", "Pick the best of your ideas and leave the others for later."],
    Saturn: ["Work in short, regular blocks.", "Check the plan again before you add more force."], ASC: ["Say what you want in plain words.", "Give people a little more space than you think they need."], MC: ["Put yourself forward.", "Pick your moment, and stay polite."],
  },
};

/** What each angle between two planets means, in a few words. */
const angles = {
  conjunction: "which means the two stand in the same place and act as one", sextile: "a friendly angle that offers a chance if you reach for it",
  square: "a tense angle that pushes you to make an adjustment", trine: "the easiest angle, where things flow with little effort",
  opposition: "which means they face each other and ask you to find a balance",
};

module.exports = { love, drive, work, quietWork, newMoon, fullMoon, tips, angles };
