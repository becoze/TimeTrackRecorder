# TimeTrackRecorder

TimeTrackRecorder is a desktop app for seeing where your day went. Draw activities on a vertical timeline, track them as they happen or mark a single moment. Your time log stays on your computer. No account is needed.

![Home shows a morning run, breakfast, reading and work on a timeline, with an activity list on the left and time by category on the right.](./docs/screenshots/home.png)

*A morning with fictional data. At 11:45, the blue arrow shows that “Draw the route map” is still running.*

## Quick Start 
Require: 
1. [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
2. Rust
3. Node.js 24
4. Microsoft Edge WebView2. usually already installed.

Check that Node.js, npm and Rust are ready
```bat
node --version
npm --version
cargo --version
rustup show active-toolchain
```


Clone or download this repository. Open a terminal in the folder containing [package.json](./package.json) and run these commands in order.
```sh
npm install
npm run tauri dev
```

More - [Run from source on Windows](./DEVELOPMENT.md#run-from-source)

## Visual timeline

Your meeting just finished and you forgot to start a timer. You can still record it.

1. **Draw the meeting.** Drag from 09:00 to 09:40 and name the activity *Team meeting*.
2. **Time the follow-up.** Start *Write notes* at 09:40 and stop it at 10:00.
3. **Mark the moment.** Add a Dot at 10:00 for *Notes sent*. It marks the time without adding minutes to your day.

<details>
<summary>See the meeting details and notes</summary>

Open *Team meeting* to check the times, add a tag or keep a checklist with the meeting notes.

![The Team meeting editor shows a 40-minute activity with the Meetings tag.](./docs/screenshots/activity.png)
![The meeting note records the chosen route. Sending the map to the team is still on the checklist.](./docs/screenshots/notes.png)

</details>

## Look back and plan ahead

- **Follow a goal.** Set up a tracking calendar for *Reading* with a daily goal of 30 minutes. See which days you reached it and open any day to review the entries.
- **Reuse a routine.** In the **Library**, create a **Template** for a recurring activity. For a whole routine, arrange activities on a separate timeline in the **Group** editor, then insert the group into your day as a plan.
- **Organise your tags.** Nest *Meetings* and *Writing* under *Work* so you can find related tags together.

<details>
<summary>See daily totals and progress towards a reading goal</summary>

Friday’s nine entries add up to five hours. Select Wednesday in the reading calendar to see how two short sessions took you past your 30-minute goal.

![Friday’s breakdown shows five hours tracked, including 1 hour 20 minutes of design and 40 minutes of meetings.](./docs/screenshots/daily-review.png)
![On Wednesday 25 November, 20 minutes on the train and 35 in the evening added up to 55 minutes of reading.](./docs/screenshots/reading-goal.png)

</details>

<details>
<summary>See tags and templates in the Library</summary>

Select *Writing* to find the notes you wrote after the meeting alongside earlier writing sessions.

![The Writing tag under Work lists 20 activities with dates, start and end times, and durations.](./docs/screenshots/tags.png)

Save a *Team meeting* template with the usual duration, tag and agenda ready for next week.

![The Team meeting template includes a 40-minute duration, the Meetings tag and a weekly checklist.](./docs/screenshots/templates.png)

</details>

<details>
<summary>See a saved routine and edit its timeline</summary>

The *Studio morning* group fits five activities into two and a half hours.

![The Groups library shows the Studio morning routine, its total duration and the time spent in each category.](./docs/screenshots/groups.png)

Open the group to arrange the steps, from planning the day to reviewing the work with the team.

![The Group editor shows planning, sketching, a coffee walk, writing and a team review on a single timeline.](./docs/screenshots/group-editor.png)

</details>

<details>
<summary>See a Pomodoro writing session</summary>

Preview four 25-minute writing sessions with five-minute breaks in between.

![The Pomodoro builder shows four writing sessions and three breaks totalling 1 hour and 55 minutes.](./docs/screenshots/pomodoro.png)

</details>

## Your data

TimeTrackRecorder stores your log in a local SQLite database. In **Settings**, you can change how the app behaves and export your log as a JSON file. Keep the file as a backup or import it on another computer. Your preferences stay on each device.

<details>
<summary>See timeline settings and backup options</summary>

Choose **Draw** or **Precision** separately for Home and the Group editor.

![Timeline settings show how to draw an activity with one drag or click once to add a Dot.](./docs/screenshots/timeline-settings.png)

In **Data and backup**, export your log or choose whether to merge an imported log with your current entries or replace them.

![Data and backup settings show the Export, Import (merge) and Import (replace) options.](./docs/screenshots/backup.png)

</details>

The [developer guide](./DEVELOPMENT.md) covers setup, testing and how the app is built.
