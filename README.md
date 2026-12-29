# Task Hub

A static frontend for a private Task Hub worker. Sign in with your existing dashboard account. The first visit to this version may require signing in again to separate local workspaces by username.

## Agent Activity Monitor

Open **Projects → Team → View activity** on a member card for that member’s direct and delegated work. You can search, replay, export and review performance without leaving the project. The member view starts with all available dates. **Back to team** returns to the roster.

Each project membership has an independent history, even when the same profile works on other projects. Changing the role, department or availability keeps the member’s history. Removing and adding the profile again creates a new membership. Earlier work stays in the global log. Recorded roles reflect the assignment at the time of the run.

Choose **Activity** for the team timeline or **Agents → View activity** for one agent. A task’s **Agent Activity Monitor** section shows its latest events and any linked plan steps. **Open full activity log** opens its searchable history. Pick **Assignments** to see running, queued and recent work. **Performance** counts recorded events and completed assignments for each agent. Agent time includes simultaneous runs and excludes waiting in the queue.

Open a row to inspect its timestamp, run, command, observed output or other available details. Switch from **Detailed** to **Summary** to focus on milestones and errors. **Live** freezes the log for reading. **Replay** walks through the selected events from oldest to newest without running anything. **Export JSON** downloads all matching pages to your device. Exports may include private output. Treat them as confidential.

**Pause** holds a queued task or interrupts its current attempt. **Resume** restarts it from the beginning. **Redirect** adds your instructions and queues a new attempt. These operations apply to all specialists in that task. Restarted work uses the normal project run allowance. **Stop** ends the task and cannot undo completed work. Related tasks with their own IDs have separate controls.

The private worker retains technical details for 90 days and keeps summary records. Older work shows saved milestones only. The monitor records events reported by the worker. A command may access files without reporting a separate file event. Output can be truncated, and cost is unavailable when the provider supplies no pricing. Common credential patterns are masked, but keep secrets out of tasks. The log excludes private reasoning and project library document bodies.

## Daily command center

**Today** opens after sign-in at the root of the site and at /today/. The Top three list suggests open personal tasks, taking deadlines and priority into account. Choose priorities to pick, reorder or create personal tasks for today. Save the plan or complete a suggested task to keep that selection for the rest of the local day. Tomorrow starts with fresh suggestions. Tasks stay on the board until you remove them.

Check off priorities and scheduled habits directly on Today. Open a due task to edit it or select an agent result, suggestion or failure to review it. The board, habit calendar and analytics use those same records. The plan is included in browser backups.

## Projects

Go to **Projects → New project** to set up a server-backed workspace. Assign existing profiles under Team. Project assignments use active team members, the current objective and approved memory. The coordinator and workflow reviewer remain internal. A project starts with no members, scheduled work or new permissions.

Open **Work** or choose **View task board** on the project overview. Each project has its own board and searchable list. Filter by a team member to see their direct assignments and their part in coordinated jobs. **Assigned to** shows the intended recipients or delegated specialists. **Working now** shows current activity. Open a card for instructions, individual agent assignments, results and follow-up actions. The list includes dismissed and discarded work.

- **Backlog** and **Ready** hold drafts in this browser. Use the plus button in either column or choose **New task**. Drag a draft between columns or use its move menu. Moving it to **Queued** opens the editor. Choose **Queue task** to send it.
- **Queued** includes submitted jobs waiting for capacity or prerequisites. A failed dependency shows as **Blocked**. **In progress** follows running work, including concurrent specialists. The worker controls these states.
- **Review** groups new results, failures and suggestions. Mark a delivered result reviewed to move it to **Done**. Review marks and draft stages are shared with the main Tasks board in this browser. A local label that matches the project name does not link a task to a project.

Choose **New chat** in Work to start a project conversation. Checking **Save this message as a decision** records your next coordinator message verbatim. Use **Decisions** to review proposals and **Memory** to edit or retire records. Earlier versions remain in history. Direct assignments can use notes scoped to a department or agent. Project outputs are visible to the owner and can be shared through dependencies within that project. Keep secrets and sensitive information out of prompts and records.

Use **Routines** to enable daily or weekly internal work. The server checks for due runs in the project time zone and can catch up later the same day. Pause blocks new dispatch. Running work can finish. A missed run or failed result requires review. Download a project export from its header. It contains private data in plain text. Browser backups cover local planning only. A local label alone does not grant access to project context.

### Agent search

Open **Projects → Library** to search the project-wide sources available to agents. Choose **Share documents**, select the notes to send to this project and choose **Share selected**. The private worker stores the full text. Only the selected copies become searchable. Agents can search them during chat, assignments, planning, routines and review, even when the browser is closed. A project export includes the shared text.

After editing a browser note, use **Update** in the library to replace the shared copy. **Stop sharing** removes that copy from future assignments. A running assignment uses its starting snapshot. Earlier results, attachments, history and backups may still contain material. Deleting a local note leaves the shared copy in place. Keep secrets out of shared documents.

Each project run retains its initial brief, including pins and applicable decisions. Agents can also search active memory beyond that brief by keyword, browse titles, refine a search and read longer documents in sections. Search excludes pending, retired and superseded memory. Agent and department records are available only to matching direct assignments. The coordinator and automatic workflow reviewer use project-wide search. The task detail lists **Agent library activity** when tools were used. A match means a result was returned. Opened means the agent requested source text.

## Plan and assign work

Open **Tasks → Board** to see planning, active work and delivered results together. Search text, filter by project, priority and agent, or sort by due date. Drag cards between available columns or use the move control on the card. On a phone, tap a column heading above the board to jump to it.

- **My work** shows personal tasks. Choose **Me** in New task to keep the task in this browser. Tick the circle to finish it or reopen it. Personal tasks never enter the worker queue unless you explicitly change the assignee and queue the task.
- **Agents** shows drafts and worker runs. Save a draft to Backlog or Ready. Choose **Queue task** to send it. Assign a specialist, let the coordinator decide, or select **All specialists** to confirm one run per assignable specialist. Automatic roles are excluded. The group receives only the selected references. After an interruption, open the remaining draft, check the queue for unconfirmed deliveries and reattach local files as needed.
- **In progress** includes queued and running jobs. Their status comes from the worker. In **Review**, open new results and mark them reviewed, retry failures or decide on suggestions. Prior completed jobs start in Done. **Queue & history** preserves the original server list including discarded jobs.

## Prompt agents and use notes

In **Chat**, select a specialist for a direct task or use the coordinator for conversation and splitting work. Open a completed result and choose **Follow up** to use it as a dependency.

Generated images appear inline in the task result, expanded agent results and Chat. Select an image to enlarge it, switch between **Actual size** and **Fit to screen**, or **Download** the original. Close the preview with × or Escape. If an image fails to load, select **Retry**.

The dashboard fetches generated files through your signed-in worker session. PNG, JPEG, WebP and GIF images are supported. External image URLs remain links so opening a result does not contact another site. Project exports include references to worker images. Download the original files separately for offline use.

Save Markdown notes under **Documents**. Search by project or contents, pin notes, preview Markdown and export individual files. Use a note in a task or prompt. **Agents → Default documents** preselects context for a particular agent. Review the document chips before sending. Removing a chip excludes that document for this submission.

Tasks and direct specialist prompts accept up to four documents and text files totaling 64 KiB. Coordinator chat includes document text in the message, with a combined limit of 16,000 characters. Submitted copies remain in the worker's task history even if a local note is edited or deleted.

## Habits and analytics

In **Habits**, pick the days you want to repeat an action. Check it off today or use earlier weeks to record past days. Streaks count scheduled days. Changing the schedule recalculates past adherence, while keeping the recorded check-ins.

In **Analytics**, select 7, 30 or 90 days. The task owner filter separates personal tasks and agent assignments. Open, overdue and due-today counts are current. Completion trends count personal tasks by completion time and each successful agent run by delivery time, including results awaiting review. The separate habit section compares check-ins with scheduled days through today.

## Storage and backups

The worker stores submitted jobs, chats, agents and results. This repository contains the frontend only. Personal tasks, drafts, labels, due dates, priority, review decisions, defaults, notes and habits use local storage for this browser profile and username. They do not automatically sync between devices. Local storage and backup files are plain text. Anyone with access to the browser profile may be able to read them. Use a private profile and keep sensitive information out of notes.

Use **Backups → Download backup** before clearing site data or switching devices. Restoring a backup replaces local workspace data after confirmation. It does not change the worker queue. Keep backups out of this public repository.

## Development

All route copies of index.html must match the root page. The static assets have no build step. The integration test uses Node.js 20 or later, Playwright and Chrome. It loads local files and intercepts all browser requests with sample data.

```sh
npm install --no-save --package-lock=false playwright
node _tests/dashboard.cjs
node _tests/project-board.cjs
node _tests/task-images.cjs
```

Set the SCREENSHOTS environment variable to a directory outside the repository to capture test previews. The checks cover sign-in, workspace isolation, task flows, partial submissions, context, chat, habit check-ins, analytics, backups and responsive layouts. Live worker operation requires the configured API and a valid session.
