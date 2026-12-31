/**
 * Help FAQ — native answers that match the public dokkit.space FAQ where it
 * fits. Hard prices stay out of the app.
 */

export type HelpFaqItem = {
  id: string;
  question: string;
  answer: string;
  link?: { href: string; label: string };
};

export const HELP_FAQ: HelpFaqItem[] = [
  {
    id: 'android',
    question: 'Is there an Android app, and how do I install it?',
    answer:
      'Yes. Use the Download for Android button on dokkit.space to get the APK, open it on your Android phone, and allow install from this browser when Android asks. It needs Android 8.0 or newer. The app always shows the live Dokkit app, so it updates as Dokkit updates.',
  },
  {
    id: 'phone',
    question: 'Does it work on my phone?',
    answer:
      'Yes. Dokkit runs in the browser on any phone and is built for use between sites and jobs. On Android there is an app with home screen widgets and quick capture. On other phones you can install it as a web app where your browser allows.',
  },
  {
    id: 'offline',
    question: 'Does Dokkit work offline?',
    answer:
      'Yes, for work you have already opened on the device. Without signal you can still add tasks, tick work off, carry a task, or edit a job or meeting. Changes save on the phone and sync when the connection returns. A quiet line shows what is waiting, such as “Offline · 2 changes on device”, and you can tap Retry sync if a change will not go through. Open the offline tutorial in Help for the full walkthrough.',
  },
  {
    id: 'data',
    question: 'Who owns my data?',
    answer:
      'You do. Your jobs, tasks, notes, meetings and files are yours. From Account in the app, open Data, then tap Export my data to download a JSON copy. If you leave, tap Delete my account permanently on the same screen.',
  },
  {
    id: 'notifications',
    question: 'Which notifications does Dokkit send?',
    answer:
      'Only a few useful ones: tasks due today or carried, a meeting reminder before it starts, work shared by a teammate, and a short morning plan. Open Preferences, then Notifications, to turn them on and pick which alerts you want. You can also set how early meetings remind you and choose quiet hours. Dokkit does not send guilt nudges or daily scores. Push delivery uses Firebase Cloud Messaging when it is configured, or standard web push otherwise. The Android app reads these same switches and times and uses its own Android notification permission. Keep notifications allowed for this site; on Android, set Chrome battery use to Unrestricted for best background delivery.',
  },
  {
    id: 'capture',
    question: 'How does capture work?',
    answer:
      'Type the day as it comes: jobs, callbacks, follow-ups, reminders and the noise in between. Dokkit turns it into structured work on Today with no forms to fill. Check the review cards, then tap Add selected to Today. Nothing is saved until you confirm it.',
  },
  {
    id: 'calendar',
    question: 'What about calendar sync?',
    answer:
      'Calendar sync is live. Connect the calendar you already use from Connections, and its commitments show on the calendar and count toward what fits. Provider events stay read-only in Dokkit. Meetings and fixed commitments in Dokkit also stay where they are when movable work moves.',
  },
  {
    id: 'calendar-counting',
    question: 'How does Calendar count hours and layers?',
    answer:
      'Every layer is drawn by default, and the fit read always counts all four. Overlapping blocks merge and each commitment is counted once. A hidden layer leaves the drawing, not the count. Solo shows one layer but still counts every layer. Outlook rows that mirror a synced event stay out, so hours do not double up. Blocks outside the workday are listed for the whole day but do not count in capacity.',
  },
  {
    id: 'calendar-move',
    question: 'How do I move a meeting on Calendar?',
    answer:
      'Drag a Dokkit meeting up or down to move it. With a keyboard, hold Alt and press the up or down arrow. Outlook blocks and connected calendar events stay read-only. Move those in your own calendar.',
  },
  {
    id: 'day-plan',
    question: 'How does the day plan decide what fits?',
    answer:
      'An empty day stays open for what comes up. Work stays in Work Dokkit couldn’t place only when a real constraint, a dependency or missing information blocks it. Due later reminders stay visible and are considered when their due date arrives. The day dial previews a gap without moving work. Tap a gap, a booked block or a number to see what makes it up. Selected day lists only work assigned to that date.',
  },
  {
    id: 'pattern-reality',
    question: 'What do the pattern note and Reality Check mean?',
    answer:
      'The pattern note comes from repeated completed work, not a generic productivity rule. Recorded time is what future plans use. Reality Check compares planned work with the record of what happened. It is not a score; it is useful evidence for the next day.',
  },
  {
    id: 'capture-review',
    question: 'What happens before Capture saves work?',
    answer:
      'Nothing is saved until you add the selected proposals to Today. Review each card first. Optional suggestions only apply if you accept them. Any learned time comes from your past work. If you change the capture after review, re-interpret it before adding anything.',
  },
  {
    id: 'jobs-drive',
    question: 'Does Dokkit change my Google Drive files?',
    answer:
      'No. Dokkit does not move or delete Drive files. You can link a folder at any depth, or create this Job’s folder. Creating a Job from a folder keeps the Drive folder and the Dokkit Job as one record.',
  },
  {
    id: 'meetings-export',
    question: 'What should I know about meeting records and exports?',
    answer:
      'A meeting time is optional. Voice sources are found on this device only and nothing is sent off your phone. Always remembers the choice on this device. Transcripts use the connected provider; if none is set up they are marked unavailable and original audio is included. PDF photos are re-encoded. An Evidence Package keeps your originals. Meeting actions not yet in your task list count as open loops.',
  },
  {
    id: 'travel-evidence',
    question: 'How does Travel assess routes and disruption evidence?',
    answer:
      'Commutes and local travel are assessed separately from multi-day trip plans. Unknown travel time is not treated as zero. A disruption is user-reported information, not a live provider update. Timing is checked against linked fixed stops. Transfer time stays unverified and nothing is rescheduled. Landing opens a flight day after 45 minutes; departure closes it. Recovery transfer estimates are user-supplied.',
  },
  {
    id: 'incoming-email',
    question: 'What happens to work that arrives in Incoming?',
    answer:
      'Work from email and connected tools lands in Incoming first. Review what Dokkit understood, then approve what becomes part of your day. Nothing is added without your approval. If Outlook supplies only the message-list row, Dokkit has the sender and subject only. Paste the body or load the original message to create work. Information-only emails stay in their own section.',
  },
  {
    id: 'admin-notes',
    question: 'What do the admin notes mean?',
    answer:
      'Admin shows aggregate numbers, not individual file contents or message bodies. Metric notes define what each number counts. Active session inventories are not listed yet because they need a defined retention and privacy policy. Secrets stay in environment variables and are never shown. Role and owner changes are recorded in the audit log. Deleting an account cannot be undone.',
  },
  {
    id: 'unfinished',
    question: 'What if I don’t finish everything?',
    answer:
      'That is normal. Work that can wait carries to another day with a clear reason. A fixed meeting or commitment stays where it is. Nothing is scored as failure, and the plan reshapes around the real day.',
  },
  {
    id: 'how-it-works',
    question: 'How does Dokkit work?',
    answer:
      'Today shows the day in four periods: Morning, Midday, Afternoon and Evening. Work sits in the period it fits, and a period with nothing in it stays open. Open Tutorials for short walkthroughs written as a normal trade day, or tap Try it on a step to start the guided walkthrough.',
    link: { href: '/help', label: 'See how Dokkit works' },
  },
  {
    id: 'help',
    question: 'How do I get help?',
    answer:
      'Start with Tutorials in Help for short walkthroughs written as a normal trade day, or check this FAQ. Tap Try it on any tutorial step to start a guided walkthrough: a small pop-up points at the real control, moves along as you tap and act, and saves your place so you can pick up where you left off. If you still need a hand, use Contact in Help to send feedback, a bug or an idea straight to the support inbox, or email support@dokkit.space. For a bug, tell us what you were doing, what happened and what you expected. A screenshot helps.',
  },
];
