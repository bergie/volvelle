# Volvelle Design Rules: Screen Craft Constraints (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`, provisional in place until first release)
* **License:** CC0-1.0
* **Applies To:** Composition of every Volvelle ROM screen, all viewport tiers. It is the craft layer under the HIG's category question (HIG §1.3), written for ROM authors and coding agents as **checkable constraints** (`utility.md` §1 idiom: MUST / DEFAULT), not design theory.
* **Companions:** [hig.md](hig.md) (`100K`) is the normative HIG: geometry tiers, palette, font metrics, input chords, widgets, metadata. [app.md](app.md) (`100K`) holds the ROM authoring guidelines.

## 1. Scope and lineage

The HIG decides **what** a ROM is (information, manipulation, or communication software, HIG §1.3) and owns the platform contracts. This document decides **how** a composed screen reads: the constraint layer that turns the canon (Bret Victor's [Magic Ink](https://worrydream.com/MagicInk/), Tufte, Müller-Brockmann, Gestalt, Butterick, the 1987 Macintosh Human Interface Guidelines, Acme) into deterministic layout judgment an agent can self-audit against (§6). Where a rule elaborates a HIG norm, it cites it. The HIG is the contract, and on any conflict the HIG wins and this document gets fixed.

Chapter mapping: **§2** applies to every category. **§3-§5** are the per-category crafts. Most ROMs need one primary chapter plus §2, and communication ROMs (§5) explicitly borrow §3 and §4. **§6** is the audit recipe, and **§7** the sources.

## 2. Shared craft (all categories)

* **Grid subdivision, not coordinates** ([Josef Müller-Brockmann](https://en.wikipedia.org/wiki/Josef_M%C3%BCller-Brockmann)). A view MUST be expressible as whole-cell subdivisions of the read-back viewport. Panes, columns, gutters, and margins are cell counts, never arbitrary pixel positions, and internal gutters are multiples of `8 px` (HIG §2.2 refresh alignment, §4.2 cell metrics, `app.md` §3.1). DEFAULT: derive a small division tree at reset (`40 × 15` at Compact Standard) and place every element inside it. Asymmetric balance (weighting content over chrome) is allowed, but arbitrary placement is not.
* **One alignment axis** (Robin Williams, CRAP). All left edges in a view share one column, and likewise right edges where right-aligned metadata exists. A view MAY carry at most one deliberate alignment exception, and it must mean something (the composer's own turns, §5). If reading a layout makes the eye zigzag across three or more x-positions, the layout is wrong.
* **Proximity before enclosure** ([Gestalt principles of grouping](https://en.wikipedia.org/wiki/Principles_of_grouping)). Related things sit closer together than unrelated things. Groups separate by **≥ 1 blank cell** at the active font step (`8`/`16`/`24 px`). Draw a frame only when the boundary itself carries meaning: a modal separates itself from context (app.md §5.3 `ui-modal`), while a list row does not, because selection inversion is the separator (HIG §3, §7.2). DEFAULT: when tempted to draw a box, try whitespace first.
* **Emphasis budget: one per view** ([Butterick](https://practicaltypography.com/bold-or-italic.html)). Each view spends exactly one emphasis mechanism, drawn from the platform's fixed vocabulary: **video inversion means selection/focus**, **dotted underline means editable**, **dotted border means selector** (HIG §7.2), **bold means header**, and **solid fill is reserved for active selection and primary focus** (HIG §2.5). Mechanisms MUST NOT be stacked (inverted *and* bold), and MUST NOT be repurposed. Inversion never decorates. If everything is emphasized, nothing is, and a view that needs no emphasis spends none.
* **Two-tone audit** (Susan Kare, [1987 Macintosh Human Interface Guidelines](https://archive.org/details/macintoshhumanin0000unse)). Any composed view MUST remain fully legible with palette indexes `2`/`3` stripped to ink or dropped, the operational form of the 1-bit contrast guarantee (HIG §3, §2.4). Hairlines (index `2`) separate, and they never inform.
* **Paper baseline** (Magic Ink[^paper]). The static frame, drawn once at zero power, is the deliverable for every category (HIG §1.3). The information view is a useful picture, the tool's resting frame shows the current model (§4), and the thread shows the conversation with honest delivery state (§5). If a printed flyer of the frame would embarrass its designer, the screen is not done.

## 3. Information software: the reading craft

Information software is approached **as a graphic design project** (Magic Ink, HIG §1.3): the screen answers the viewer's likely questions without asking her anything.

* **Design from the questions.** Before any layout, the designer writes down, per view: What is relevant information here? What questions will she bring to this screen? What situations will she want to compare? What decision is she trying to make? DEFAULT: the default view answers the most likely question with **zero interaction**. Context comes from the environment and history, and interaction (which here is nothing but navigation around the data space) is the last resort (HIG §1.3).
* **Data-ink audit** ([Tufte](https://en.wikipedia.org/wiki/Data-ink_ratio)). Every pixel MUST either encode data or separate groups of data. Decorative ink (frames around labels, boxes around rows that inversion already separates, borders under things that whitespace already separates) MUST be removed. Test: delete the element. If no information is lost, it does not come back. Chrome is a cost paid only to answer a question the content cannot (HIG §2.2 is this rule's normative form).
* **Small multiples** ([Tufte](https://en.wikipedia.org/wiki/Small_multiple)). Repetition and comparison happen through repeated, word-sized graphics, not one big chart: `widget.pbm` telemetry strips in launcher rows (HIG §2.3, `launcher.md` §4), [sparkline](https://en.wikipedia.org/wiki/Sparkline) pills in status zones, mini-bars per forecast day. A comparison MUST NOT require paging: if the viewer's question is comparative, the compared values share one frame.
* **Macro/micro in one frame** (Tufte, [*Envisioning Information*](https://www.edwardtufte.com/tufte/books_ei)). Overview and detail coexist in the static frame (headline plus the `48 h` table, account list plus unread counts) rather than a dashboard that demands drill-down navigation to answer the top question. Navigation is excise[^excise] (HIG §1.3, §1.4). The context engine's route horizon makes this literal: destination-linked subjects rise as `DTG` shrinks, and the frame answers where you are going, not just where you are (`context.md` §2).
* **Measure** ([Butterick](https://practicaltypography.com/line-length.html), adapted to fixed cells[^measure]). Prose wraps at pane width on Compact, since the `40`-cell grid is the physical ceiling and the paper baseline demands it be used. On Regular/Large a column of roughly `45-50` cells is the ceiling, beyond which text MUST wrap into columns rather than stretch full-width. Numbers the viewer will compare render tabular (`Atkinson Hyperlegible Mono`, HIG §4.1).
* **`Now` is the prime landmark** ([Magic Ink](https://worrydream.com/MagicInk/)): in any data space with a temporal dimension, "now" is almost always the prime landmark. Time-ordered views open anchored at the current moment (the agenda at today, the log at the latest entry, the spool at the newest job), never at the top of the archive, and show distance to now (`12 min ago`) wherever the comparison matters (`utility.md` §7.9 staleness). Moving away from now is a deliberate command, and returning is one action, never a trek.
* **An empty view is still an information view.** When a list or feed is empty, the viewer's question becomes *why is it empty*. The frame must answer from the state of the source (`[ OFFLINE ]`, `[ QUEUED: NO SPOOLER ]`, filter matched nothing) and carry one concrete instance of what would fill it (a first-run sample row, the action that creates data). Never a bare `No results`, and never a blank content pane. The states are mandated by `utility.md` §7.12 and HIG §7, and this is the craft of rendering them.

## 4. Manipulation software: the tool craft

Manipulation software mimics working with a physical tool (Magic Ink): the user operates a continuously visible representation of a model. Three rules differ from §3:

* **Three legitimate inks.** The data-ink test widens by exactly two classes. Pixels MAY encode **model state**, **affordance** (visible verbs, hit targets, data about the machine), or **feedback** (the visible consequence of an input). Everything else is still removed. A visible `enter open` hint is data, and a full-screen redraw where two rows changed is not.
* **Tight loop.** Every input produces a visible change in one bounded redraw. On e-ink, the dirty-region discipline (`app.md` §6) is the tool's responsiveness budget: a cursor move redraws the old and new row, and a toggle redraws its widget. A tool that flashes the whole screen per keystroke feels broken, and one that redraws two rows feels instant. No continuous animations fake the loop (HIG §2.2, where progress is step counters).
* **The resting frame is the model.** At idle, a manipulation view is an information view of the current artifact, and §3 applies, including the paper baseline: the editor shows the buffer, not the menu, and the calculator shows the tape, not a keypad hero. Chrome appears when summoned (HIG §2.2) and never displaces the model.
* **Recoverability is a visible affordance.** Zero-modal auto-save (HIG §7.3) means the redraw *is* the feedback, with no save dialogs and no spinners. Confirmation exists only for irreversible destruction (HIG §7.3), and the state escape hatch (`app.md` §7.4) MUST be reachable from the command surface in one action. A tool's sense of safety comes from seeing where the exit is.

## 5. Communication software: the shared-model craft

A communication ROM is a hybrid: reading the thread is information software (§3 applies wholesale), and composing is manipulation (§4 applies). What the category adds is the **envelope**: the delivery semantics around the conversation.

* **The envelope is content.** Queue state, age, and failure are first-class data, rendered honestly next to the turn they concern (`[ QUEUED ]`, `12 h`, `[Deferred: 420 KB]`, `utility.md` §7.6 and `comms.md` §5.2), never progress UI implying imminent delivery, and never a status sub-screen the user must open. If the viewer's question is *"did it arrive?"*, the frame must answer it.
* **Thread grouping** (Gestalt). Message turns separate by ≥ 1 blank cell or a hairline rule. Sender and time metadata render quieter (index `2`) than body text, and unread markers are glyphs, never color (HIG §3).
* **Parties by axis, not color.** Whose turn it is MUST be readable in two-tone: alignment, sender glyphs, or inversion, never palette index (HIG §3 Never-Hue-Alone). On the `40`-column grid the DEFAULT is a single left axis with sender glyphs. Right-axis mirroring is a view's one deliberate alignment exception (§2) and lives on Regular/Large.
* **Compose is a tool.** The composer is a manipulation surface (§4). The draft is the always-visible model, and send is a verb whose consequence is an honest envelope state. The paper-baseline frame shows the thread with the queued turn already in place, marked as queued.

## 6. Layout audit recipe

Run against every composed screen, in order. A failed MUST blocks the HIG conformance claim (`app.md` §9):

- [ ] Every element is placeable in a whole-cell subdivision of the read-back viewport, and gutters are `8 px` multiples (§2)
- [ ] Left edges share one axis, with at most one deliberate exception that means something (§2)
- [ ] Groups separate by ≥ 1 blank cell, every frame drawn carries meaning, and delete-and-test leaves no information loss (§2, §3)
- [ ] One emphasis mechanism per view, from the fixed vocabulary, with no stacking (§2)
- [ ] The view passes the two-tone audit with indexes `2`/`3` stripped (§2)
- [ ] (information) The default frame answers the design note's top question with zero interaction, and comparisons share one frame (§3)
- [ ] (manipulation) The idle frame shows the model, and the last keystroke changed bounded regions only (§4)
- [ ] (communication) Every visible turn carries honest delivery state, and parties are readable in two-tone (§5)
- [ ] The power-off frame is a useful picture. Print it on paper. If the paper version would embarrass a printed flyer, the screen is not done (§2)

### 6.1 Whole-platform scenario audit

The checklist above judges screens in isolation, and one scenario audits the **seams**. Walk *writing a paper end-to-end on the Compact tier*, the workflow the e-ink-computing practice is built around ([Kincaid MacDonald, *The E-ink Computing Challenge*](https://riddle.press/the-e-ink-computing-challenge/), 2026): clip sources (`read-later.rom` → `read.rom`), highlight (reader §5.7), collect and sketch (`notes.rom`), draft by keyboard (`edit.rom`), and submit or share via spool. The scenario passes when:

- [ ] Every transition in the flow (read → highlight → collect → draft → submit) is one or two commands with no detour through a host UI or file manager
- [ ] No transition blocks on network I/O or a modal (HIG §1). Deferred network work appears as visible states (`[ QUEUED ]`, `[ DEFERRED ]`), never silence (`utility.md` §7.6, §7.12)
- [ ] Every intermediate artifact is plain text in its Maildir, inspectable and diffable without Volvelle (`utility.md`)
- [ ] The workflow is fully exercisable offline, and the only network steps are spool deliveries
- [ ] Each ROM's views along the flow pass the screen checklist above at `40 × 15`

## 7. Sources

The ideas are restated above in original phrasing as checkable constraints. The sources are prose for humans and are deliberately **not** vendored (Tufte, Müller-Brockmann, and Williams are copyrighted books. Only the ideas, which are free, travel):

- Bret Victor, [Magic Ink: Information Software and the Graphical Interface](https://worrydream.com/MagicInk/) (2006). The category question (HIG §1.3), environment/history before interaction, the paper baseline, and tool feel.
- Edward Tufte, [*The Visual Display of Quantitative Information*](https://www.edwardtufte.com/tufte/books_vdqi) (2001) and [*Envisioning Information*](https://www.edwardtufte.com/tufte/books_ei) (1990). [Data-ink](https://en.wikipedia.org/wiki/Data-ink_ratio), [small multiples](https://en.wikipedia.org/wiki/Small_multiple), and macro/micro readings.
- [Josef Müller-Brockmann](https://en.wikipedia.org/wiki/Josef_M%C3%BCller-Brockmann), *Grid Systems in Graphic Design* (Niggli). Subdivision, rhythmic structure, and asymmetric balance.
- Robin Williams, *The Non-Designer's Design Book*. CRAP: contrast, repetition, alignment, proximity.
- [Gestalt principles of grouping](https://en.wikipedia.org/wiki/Principles_of_grouping). Proximity, similarity, enclosure, and figure-ground: grouping without boxes.
- Matthew Butterick, [Practical Typography](https://practicaltypography.com/). [Measure](https://practicaltypography.com/line-length.html), spacing, and the ban on [competing emphasis](https://practicaltypography.com/bold-or-italic.html), adapted here to fixed bitmap cells.
- *Apple Human Interface Guidelines: The Apple Desktop Interface* (1987). The 1-bit iconography canon ([scanned](https://archive.org/details/macintoshhumanin0000unse)). The original Mac team tells the stories behind it at [Folklore.org](https://www.folklore.org/), especially Susan Kare's [World Class Icons](https://www.folklore.org/StoryView.py?story=World_Class_Icons.txt).
- Rob Pike, *Acme: A User Interface for Programmers* (USENIX Summer 1994 Technical Conference). Text-driven surfaces and no decorative chrome. The [Acme manual](https://9p.io/magic/man2html/1/acme) is the operational form (HIG §1, tradition 3).

[^paper]: Magic Ink: "If information software can't present its data at least as well as a piece of paper, how have we progressed?"

[^excise]: Alan Cooper, *About Face* (2003), quoted in Magic Ink's "Interactivity considered harmful": "navigation through software does not meet user goals, needs, or desires… it represents pure excise."

[^measure]: Butterick's rule is a 45-90 character measure. Compact's `40`-cell grid is physically below that range, so the screen sets the measure there. Wherever columns are possible (Regular/Large tiers), the rule applies normally.
