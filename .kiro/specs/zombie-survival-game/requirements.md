# Requirements Document

## Introduction

This feature turns the Phase 5 demo in `apps/haunted-survival` into a complete first-person zombie attack game that is played with a phone as the controller. The player pairs a phone by QR code, turns the phone to look around, taps Fire to shoot, and watches a radar on the phone to see where zombies come from. Zombies spawn around the player and approach in waves of rising difficulty. The desktop page shows the 3D view, a heads-up display and the pairing screens.

### Current state

The app already contains a working base, which this feature completes and hardens rather than replaces:

- `game/logic.ts` holds pure rules: look, fire with line-of-sight hit detection and headshots, a magazine of 8 with reload, two zombie kinds (walker and brute), waves, intermission, damage, score and game over. `step` takes the time step and a random source.
- `session.ts` and `phone.ts` connect the rules to MotionFlow: pairing and QR, three registered modes (`lobby`, `play`, `over`), gyroscope rate input, Fire input, radar updates about 10 times per second, haptic and flash feedback on being hit and on game over.
- `Scene.tsx`, `Ui.tsx` and `audio.ts` draw the scene, the HUD, the pairing and game-over overlays and synthesized sound.
- `settings.ts` stores sensitivity, axis inversion and the best score, parsed with Zod.

Gaps that this feature closes:

- The phone has no Recenter control. The only recenter is the keyboard key `C`, and it resets pitch only.
- There is no look fallback on the phone when motion is unavailable. Only mouse drag on the desktop works.
- The phone has no Reload control. Reload happens only automatically on an empty magazine or by keyboard.
- Sound and haptics cannot be switched off, and there is no reduced-effects option.
- The game does not give feedback on the phone at wave start, and does not send any audio cue to the phone.
- The player cannot pause on purpose. The game pauses only when the phone disconnects.
- The HUD has no kill feed.
- The title and copy use the "Haunted Survival" theme instead of a zombie theme.
- There are no tests for the session, the phone link, the layouts or the settings, and no property-based tests for the game rules.

Assumptions: the app folder name `apps/haunted-survival` stays unchanged. Only the player-facing title and copy change to the zombie theme. Numeric values marked "current value" are taken from the existing `CONFIG` and are retained unless the design shows a reason to change them. The choice between the `tilt` and `gyroscope` Motion_Source for turning the view is left to the design. Either source must satisfy the Look and Recenter requirements. Controller-side motion needs HTTPS and a one-tap "Enable motion" permission on iPhone.

## Glossary

- **Game**: The zombie attack game in `apps/haunted-survival`, including its pure rules, its session logic, its 3D scene and its HUD.
- **Game_Rules**: The pure module that holds all game state transitions. It uses no DOM, no three.js and no timers, and takes the time step and a random source as inputs.
- **Game_Session**: The module that connects Game_Rules to the Phone_Link, the sound, the settings and the HUD.
- **Phone_Link**: The module that connects the Game to the Host_SDK: pairing, modes, input handlers and feedback.
- **Host_SDK**: The desktop-side API in `@motionflow/core` (`createMotion`, `motion`, `registerMode`, `setMode`, `feedback`, `radarPoints`).
- **Controller_App**: The phone web app in `controller` that renders the active Layout.
- **Player**: The person playing the Game.
- **Phone**: The smartphone paired with the Game as the Player's controller.
- **Pairing_Screen**: The desktop overlay that shows the QR code, the connection status and the setup steps.
- **HUD**: The desktop overlay that shows health, score, wave, ammo, crosshair and other play information.
- **View**: The direction the Player looks, described by yaw (degrees clockwise from north, in the range 0 to under 360) and pitch (degrees upward, limited to the range -35 to 35).
- **Look_Input**: Rotation of the Phone that changes the View.
- **Recenter**: An action that sets the current Phone orientation as the neutral orientation for Look_Input and sets pitch to 0.
- **Look_Joystick**: A Joystick on the Phone that turns the View, used when Look_Input is unavailable.
- **Zombie**: An enemy. A walker has 2 hit points, radius 0.55 and height 1.9. A brute has 5 hit points, radius 0.85 and height 2.4.
- **Zombie_Alive**: A Zombie that is not in its death animation.
- **Wave**: A numbered group of Zombies. Wave n contains 4 + 2n Zombies (current value).
- **Intermission**: The 3.5 second break between two Waves (current value).
- **Magazine**: The ammunition that can be fired before a reload. Its size is 8 (current value).
- **Shot**: One press of Fire that is accepted by Game_Rules.
- **Hit**: A Shot that damages a Zombie.
- **Headshot**: A Hit at a height of at least 78 percent of the Zombie height (current value).
- **Attack_Range**: The distance of 1.6 world units within which a Zombie damages the Player (current value).
- **Spawn_Ring**: The area between 30 and 34 world units from the Player in which Zombies appear (current value).
- **Radar_Range**: The distance of 26 world units that maps to the outer edge of a radar (current value).
- **Radar_Update**: A `radar` Feedback_Message sent to the Phone with the positions of Zombie_Alive entities relative to the View.
- **Feedback_Message**: A message from the Host_SDK to the Phone that requests a haptic, visual, audio or radar effect.
- **Settings**: The stored player preferences: sensitivity, axis inversion, sound on or off, haptics on or off, reduced effects on or off, and the best score.
- **Reduced_Effects**: A Setting that turns off camera shake and full-screen flashes on the desktop and on the Phone.
- **Phase**: One of `lobby`, `playing`, `over`.
- **Paused**: The state in which the Game does not advance time and does not accept Shots.
- **Upright**: The state in which the Phone pitch is within 30 degrees of vertical.
- **Kill_Feed**: A short list on the HUD of the most recent kills with the points each earned.

## Requirements

### Requirement 1: Pair a Phone as the controller

**User Story:** As a player, I want to scan a QR code and have my phone become the controller, so that I can start playing without installing anything.

#### Acceptance Criteria

1. WHEN the Game page opens, THE Phone_Link SHALL call `start()` on the Host_SDK exactly once, and WHEN `start()` resolves with a Pairing_URL, THE Pairing_Screen SHALL show a QR code that encodes that Pairing_URL within 500 ms.
2. WHILE the Pairing_URL has not expired and no Phone is connected, THE Pairing_Screen SHALL show the whole number of seconds left until the code expires, rounded up, and SHALL update it every 1 second.
3. WHEN the Pairing_URL expires and no Phone is connected, THE Phone_Link SHALL request a new Pairing_URL, and THE Pairing_Screen SHALL replace the QR code with one that encodes the new Pairing_URL and reset the countdown to the new expiry, within 500 ms of the new Pairing_URL arriving.
4. WHEN a Phone connects, THE Pairing_Screen SHALL hide the QR code and the countdown and show the status "Phone connected" in their place within 500 ms.
5. WHILE a Phone is connected, THE Phone_Link SHALL accept input only from that Phone and SHALL discard input from any other device without changing game state.
6. IF the Host_SDK reports an error or `start()` fails, THEN THE Pairing_Screen SHALL hide the QR code, show a message that states the failure reason, and show a "Try again" button.
7. WHEN the player activates the "Try again" button, THE Phone_Link SHALL discard the failed session, call `start()` on the Host_SDK once, and THE Pairing_Screen SHALL clear the error message and show the new QR code once `start()` resolves.
8. WHILE a Phone is connected and no motion sample has arrived, THE Pairing_Screen SHALL show a notice that states two things: iPhone users must tap "Enable motion" on the Phone, and motion access requires the page to be served over HTTPS. WHEN the first motion sample arrives, THE Pairing_Screen SHALL remove the notice.
9. THE Pairing_Screen SHALL list four setup steps in this order: 1. scan, 2. enable motion, 3. hold the Phone upright, 4. press START on the Phone.
10. WHEN the condition of a setup step is met, THE Pairing_Screen SHALL mark that step as done within 500 ms. The conditions are: scan is met when a Phone connects, enable motion is met when the first motion sample arrives, hold the Phone upright is met when the Phone's reported orientation is Upright (the Phone pitch is within 30 degrees of vertical), and press START is met when the Phone sends the START input.

### Requirement 2: Phone screens and layouts

**User Story:** As a player, I want the phone to show a clear screen for each stage of the game with large buttons, so that I can use it without looking at it.

#### Acceptance Criteria

1. WHEN the Game starts, THE Phone_Link SHALL register exactly three modes named `lobby`, `play` and `over` with the Host_SDK before the first Phone joins.
2. WHEN a Phone joins, THE Phone_Link SHALL call `setMode` for that Phone with the mode that matches the current Phase (`lobby` for the lobby Phase, `play` for the play Phase, `over` for the over Phase) within 500 ms of the join.
3. WHEN the Phase changes, THE Phone_Link SHALL call `setMode` with the mode that matches the new Phase for every connected Phone within 500 ms of the change.
4. THE `lobby` mode SHALL contain exactly one button labelled "START" with a width of at least 0.8 and a height of at least 0.5, both expressed as fractions of the Layout width and height respectively.
5. THE `over` mode SHALL contain exactly one button labelled "PLAY AGAIN" with a width of at least 0.8 and a height of at least 0.5, both expressed as fractions of the Layout width and height respectively.
6. THE `play` mode SHALL contain exactly one Fire button, one Radar, one Recenter button and one Reload button.
7. THE `play` mode SHALL give the Fire button a width of at least 0.5 and a height of at least 0.25, both expressed as fractions of the Layout width and height respectively.
8. THE `play` mode SHALL give the Recenter button and the Reload button each a width of at least 0.25 and a height of at least 0.1, both expressed as fractions of the Layout width and height respectively.
9. THE `lobby`, `play` and `over` modes SHALL each place their Components so that no two Component rectangles share an area greater than 0 (touching edges is allowed) and every Component rectangle lies within the bounds 0 to 1 of the Layout on both axes.
10. THE Game SHALL use only Layouts that pass the Layout_Schema, with at most 16 Components in each Layout.
11. THE Phone_Link SHALL label the Fire button "FIRE" in the `play` mode and use the Input_Name `button.fire` for it.
12. IF a Layout fails the Layout_Schema, exceeds 16 Components, or has overlapping Components, THEN THE Phone_Link SHALL reject that Layout, SHALL NOT call `setMode` with it, and SHALL keep the Phone's previous mode unchanged.

### Requirement 3: Look by rotating the phone

**User Story:** As a player, I want to turn my view by rotating my phone, so that aiming feels natural.

#### Acceptance Criteria

1. WHILE the Phase is `playing`, a Phone is connected and the Game is not Paused, THE Game_Session SHALL change the View by the Phone rotation received as Look_Input, in degrees, multiplied by the sensitivity Setting.
2. WHEN the Phone is turned clockwise as seen from above, THE Game_Session SHALL increase the yaw by the rotation amount multiplied by the sensitivity Setting.
3. WHEN the top of the Phone is tilted up, THE Game_Session SHALL increase the pitch by the rotation amount multiplied by the sensitivity Setting.
4. WHERE the invert-yaw Setting is on, THE Game_Session SHALL reverse the sign of the yaw change. WHERE the invert-pitch Setting is on, THE Game_Session SHALL reverse the sign of the pitch change. Each Setting affects only its own axis.
5. WHEN a Look_Input is applied, THE Game_Rules SHALL clamp the pitch to the range -35 to 35 degrees inclusive.
6. WHEN a Look_Input is applied, THE Game_Rules SHALL wrap the yaw into the range 0 (inclusive) to 360 (exclusive) degrees.
7. IF a Look_Input sample contains a value that is not a finite number (NaN, Infinity or -Infinity), THEN THE Phone_Link SHALL treat that value as 0 and SHALL continue to process the other values in the sample.
8. IF the gap between two Look_Input samples exceeds 0.15 seconds, THEN THE Phone_Link SHALL use 0.15 seconds as the time covered by the later sample. IF the gap is 0.15 seconds or less, THEN THE Phone_Link SHALL use the measured gap.
9. IF a Look_Input value has a magnitude below 0.6 degrees per second, THEN THE Game_Session SHALL ignore that value and leave that axis of the View unchanged. A value with a magnitude of exactly 0.6 degrees per second SHALL be applied.
10. IF a Look_Input comes from any device other than the connected Phone, THEN THE Game_Session SHALL ignore it and leave the View unchanged.
11. WHILE the Game is Paused, THE Game_Session SHALL ignore Look_Input and leave the View unchanged.

### Requirement 4: Recenter the view

**User Story:** As a player, I want to recenter my aim from the phone, so that I can fix drift without touching the keyboard.

#### Acceptance Criteria

1. WHEN the Player presses the Recenter button on the Phone, THE Game_Session SHALL perform a Recenter within 100 ms of the Game_Session receiving the button input.
2. WHEN the Player presses the key `C` on the desktop, THE Game_Session SHALL perform a Recenter within 100 ms of the key press.
3. WHEN a Recenter is performed, THE Game_Rules SHALL set the pitch to 0 degrees and leave the yaw unchanged.
4. WHEN a Recenter is performed, THE Game_Session SHALL show the text "View recentered" on the HUD for 1000 ms, measured from the moment the Recenter is performed.
5. WHEN a Recenter is performed while the Phone is reporting tilt input, THE Game_Session SHALL treat the most recent Phone orientation received before the Recenter as the neutral orientation, so that the aim offset derived from tilt is 0 degrees immediately after the Recenter.
6. WHEN a Recenter is performed while the "View recentered" confirmation is already visible, THE Game_Session SHALL restart the 1000 ms display period and keep a single confirmation on the HUD.
7. IF the Player presses the Recenter button on the Phone while no Phone is connected to the Game_Session, THEN THE Game_Session SHALL leave the pitch, the yaw, the neutral orientation and the HUD unchanged.

### Requirement 5: Fallback look without motion

**User Story:** As a player whose phone cannot provide motion, I want another way to look around, so that I can still play.

#### Acceptance Criteria

1. IF the Phone is connected and no motion sample has arrived within 5 seconds after the Phase becomes `playing`, THEN THE Phone_Link SHALL show the Look_Joystick on the Phone by setting a `play` mode variant that contains it, and THE Phone_Link SHALL leave the current Phase, score and health unchanged.
2. WHILE the Look_Joystick is shown and the Player holds it away from the center, THE Game_Session SHALL turn the yaw and pitch at a rate equal to the stick deflection (normalized from 0 to 1 on each axis) multiplied by the sensitivity Setting, and THE Game_Session SHALL apply no turning while the deflection is 0.
3. WHEN the Look_Joystick is released, THE Game_Session SHALL stop turning the View within one frame update, and THE Game_Session SHALL keep the yaw and pitch values at the moment of release.
4. WHEN a motion sample arrives after the Look_Joystick was shown, THE Phone_Link SHALL return the Phone to the standard `play` mode within 1 second, and THE Phone_Link SHALL hide the Look_Joystick.
5. THE Look_Joystick variant SHALL contain the Fire button, the Radar, the Reload button and the Look_Joystick, and THE Look_Joystick variant SHALL pass Layout_Schema validation.
6. WHILE no Phone is connected, THE Game SHALL accept mouse drag to turn the View, click or the Space key to fire, the key `R` to reload and the key `C` to recenter.
7. IF the Phone disconnects while the Look_Joystick is shown, THEN THE Game_Session SHALL stop turning the View within one frame update, and THE Game SHALL accept the mouse and keyboard inputs listed in criterion 6.

### Requirement 6: Fire and hit detection

**User Story:** As a player, I want to shoot where my crosshair points, so that killing zombies depends on my aim.

#### Acceptance Criteria

1. WHEN the Player presses Fire on the Phone, AND the Phase is `playing`, the Game is not Paused, the weapon is not reloading, the cooldown is 0 and the Magazine holds at least 1 round, THE Game_Rules SHALL accept one Shot and reduce the Magazine by exactly 1 round.
2. WHEN a Shot is accepted, THE Game_Rules SHALL set the cooldown to 0.28 seconds (current value), and THE Game_Rules SHALL reduce the cooldown by the elapsed time of each subsequent update until it reaches 0, with a minimum value of 0.
3. WHEN a Shot is accepted, THE Game_Rules SHALL select the single nearest Zombie_Alive that meets all of these conditions: its bearing lies within 90 degrees of the yaw, its lateral distance from the aim line is at most its radius, and its height at the aim line is between 0 and the Zombie height inclusive.
4. WHEN a Shot is accepted and no Zombie meets the conditions in criterion 3, THE Game_Rules SHALL report a Shot with no Hit and leave the hit points, positions and alive status of all Zombies unchanged.
5. WHEN a Shot selects a Zombie, THE Game_Rules SHALL report a Hit and reduce the hit points of that Zombie by 1, or by 2 if the Shot is a Headshot, and no other Zombie SHALL be changed.
6. IF a Shot is fired while the Phase is not `playing` or the Game is Paused, THEN THE Game_Rules SHALL accept no Shot and leave the Magazine, cooldown, reload state and all Zombies unchanged.
7. IF a Shot is fired while the cooldown is above 0 or the weapon is reloading, THEN THE Game_Rules SHALL accept no Shot and leave the Magazine, cooldown, reload state and all Zombies unchanged.
8. IF the Player presses Fire while the Phase is `playing`, the Game is not Paused, the Magazine is empty and the weapon is not reloading, THEN THE Game_Rules SHALL report a dry fire, start a reload, accept no Shot and leave the cooldown and all Zombies unchanged.
9. WHEN a Shot is accepted and the Magazine becomes 0, THE Game_Rules SHALL start a reload.
10. WHEN the Player presses the Reload button on the Phone or the key `R`, AND the Phase is `playing`, the Game is not Paused, the Magazine holds fewer than 8 rounds and the weapon is not reloading, THE Game_Rules SHALL start a reload.
11. WHEN a reload has lasted 1.3 seconds (current value), THE Game_Rules SHALL fill the Magazine to 8 rounds and end the reload state.
12. THE Game_Rules SHALL keep the Magazine at an integer value from 0 to 8 inclusive at all times.

### Requirement 7: Zombie spawning and movement

**User Story:** As a player, I want zombies to come at me from all around, so that I have to watch the radar and turn to face them.

#### Acceptance Criteria

1. WHEN Game_Rules spawns a Zombie, THE Game_Rules SHALL place it in the Spawn_Ring at a bearing derived from one draw of the random source, so that every bearing in the range 0 (inclusive) to 360 (exclusive) degrees is reachable and no spawned bearing falls outside that range.
2. WHILE the number of Zombie_Alive entities is 12 or more, THE Game_Rules SHALL create no new Zombie, and WHEN the number of Zombie_Alive entities drops below 12, THE Game_Rules SHALL resume spawning according to the current Wave's spawn schedule.
3. WHILE the Wave number is 3 or higher, THE Game_Rules SHALL make each newly spawned Zombie a brute with a probability of at most 0.4, and a walker otherwise.
4. WHILE the Wave number is 1 or 2, THE Game_Rules SHALL spawn only walkers, with a brute probability of exactly 0.
5. WHILE the Phase is `playing`, THE Game_Rules SHALL move each Zombie_Alive toward the Player's current position at that Zombie's own speed, advancing it by at most its speed multiplied by the elapsed time step in seconds.
6. WHILE the Phase is not `playing`, THE Game_Rules SHALL leave the position of every Zombie unchanged.
7. WHILE the distance between a Zombie_Alive and the Player is less than or equal to the Attack_Range, THE Game_Rules SHALL keep that Zombie at a distance from the Player that is no smaller than the Attack_Range, so that no movement step brings a Zombie closer than the Attack_Range.
8. WHEN the distance between two Zombie_Alive entities is less than the sum of their radii, THE Game_Rules SHALL move them apart within the same time step until their distance is at least the sum of their radii, without moving either Zombie closer to the Player than the Attack_Range.
9. WHEN 0.9 seconds of elapsed time have passed since a Zombie's death began, THE Game_Rules SHALL remove that Zombie from the state, and THE Game_Rules SHALL keep the dying Zombie in the state, not counted as a Zombie_Alive and not moving, until then.
10. WHEN Game_Rules is given the same initial state, the same sequence of random source outputs and the same sequence of time steps, THE Game_Rules SHALL produce identical Zombie positions, types and removal times on every run.

### Requirement 8: Damage to the player

**User Story:** As a player, I want zombies that reach me to hurt me, so that the game has risk.

#### Acceptance Criteria

1. WHEN a Zombie_Alive first comes within the Attack_Range of the Player, THE Game_Rules SHALL apply that Zombie's first attack to the Player after 0.5 seconds of game time have elapsed, provided the Zombie is still within the Attack_Range at that moment.
2. WHILE a Zombie_Alive remains within the Attack_Range, THE Game_Rules SHALL apply one attack from that Zombie to the Player every 1.0 second of game time after its first attack.
3. IF a Zombie_Alive leaves the Attack_Range or is killed before its next scheduled attack, THEN THE Game_Rules SHALL apply no attack from that Zombie and SHALL restart the 0.5 second first-attack delay the next time that Zombie comes within the Attack_Range.
4. WHEN a walker attacks, THE Game_Rules SHALL reduce the Player health by 10, and WHEN a brute attacks, THE Game_Rules SHALL reduce the Player health by 20.
5. WHEN multiple Zombie_Alive attacks are applied in the same time step, THE Game_Rules SHALL apply each attack's damage to the Player health, and SHALL keep the Player health at or above 0.
6. THE Game_Rules SHALL keep the Player health as a value from 0 to 100 inclusive at all times.
7. WHEN the Player health reaches 0, THE Game_Rules SHALL set the Phase to `over` and report the final score and the Wave reached.
8. WHILE the Phase is `over`, THE Game_Rules SHALL leave the Player health, score, kills and Zombies unchanged when a time step is applied.

### Requirement 9: Scoring

**User Story:** As a player, I want points for hits, kills and headshots, so that I can compare runs.

#### Acceptance Criteria

1. WHEN a Hit damages a Zombie and the Zombie's remaining health after the Hit is greater than 0, THE Game_Rules SHALL add 10 points to the score and SHALL add 0 to the kill count and the headshot count.
2. WHEN a Hit reduces a walker's remaining health to 0 or below, THE Game_Rules SHALL add 100 points to the score.
3. WHEN a Hit reduces a brute's remaining health to 0 or below, THE Game_Rules SHALL add 300 points to the score.
4. WHEN a Headshot reduces a Zombie's remaining health to 0 or below, THE Game_Rules SHALL add 50 points to the score in addition to the points for the kill defined in criteria 2 and 3, and SHALL add 1 to the headshot count.
5. WHEN a Hit reduces a Zombie's remaining health to 0 or below, THE Game_Rules SHALL add 1 to the kill count exactly once for that Zombie, and SHALL NOT award the 10-point non-kill Hit score for that Hit.
6. WHILE a run is in progress, THE Game_Rules SHALL keep the score, the kill count and the headshot count each greater than or equal to its value after the previous scoring event.
7. WHEN a run ends with a final score strictly greater than the stored best score, THE Game_Session SHALL replace the stored best score with the final score and SHALL mark the run result as a new best.
8. WHEN a run ends with a final score less than or equal to the stored best score, THE Game_Session SHALL keep the stored best score unchanged and SHALL NOT mark the run result as a new best.

### Requirement 10: Waves and rising difficulty

**User Story:** As a player, I want each wave to be harder than the last, so that the game stays challenging.

#### Acceptance Criteria

1. WHEN a run starts, THE Game_Rules SHALL start Wave 1 with 6 Zombies to spawn (4 + 2), set health to 100, set the Magazine to 8 rounds, and set the score to 0.
2. WHEN all Zombies of a Wave have spawned and the count of Zombie_Alive is 0, THE Game_Rules SHALL report the Wave as cleared and start the Intermission.
3. WHEN a Wave is cleared, THE Game_Rules SHALL set health to the lesser of (current health + 15) and 100, and set the Magazine to 8 rounds.
4. WHEN the Intermission has lasted 3.5 seconds of game time, THE Game_Rules SHALL start Wave n+1, where n is the number of the Wave that was cleared.
5. THE Game_Rules SHALL give Wave n+1 exactly 2 more Zombies to spawn than Wave n, for every integer n from 1 to the highest Wave reached in the run.
6. THE Game_Rules SHALL give a walker spawned in Wave n+1 a base speed greater than or equal to the base speed of a walker spawned in Wave n, and never above the maximum walker speed of 3.2 world units per second.
7. THE Game_Rules SHALL give the mean delay between spawns in Wave n+1 a value less than or equal to the mean in Wave n, and never below a minimum mean delay greater than 0 seconds.
8. IF health is 0 or less during a Wave or an Intermission, THEN THE Game_Rules SHALL end the run, stop spawning Zombies, and keep the final score and the Wave number reached.

### Requirement 11: Radar on the phone

**User Story:** As a player, I want a radar on my phone that shows where zombies are relative to where I am facing, so that I know which way to turn.

#### Acceptance Criteria

1. WHILE the Phase is `playing` and a Phone is connected, THE Phone_Link SHALL send Radar_Updates at an interval of at least 0.1 seconds and at most 0.15 seconds between consecutive updates (a rate between 6.67 and 10 updates per second).
2. WHEN a Radar_Update is built, THE Phone_Link SHALL compute its points with `radarPoints`, using the Player position as the origin, the Radar_Range as the range, and the current yaw of the View as the heading.
3. THE Radar_Update SHALL contain one point for each Zombie_Alive whose distance from the Player is less than or equal to the Radar_Range, and no point for a Zombie in a death animation.
4. IF more than 64 Zombie_Alive are within the Radar_Range, THEN THE Radar_Update SHALL contain exactly 64 points, chosen as the 64 Zombies nearest to the Player.
5. THE Radar_Update SHALL give a Zombie straight ahead of the View the angle 0, and SHALL give a Zombie at a clockwise yaw offset of d degrees the angle `d mod 360`, in the range 0 (inclusive) to 360 (exclusive).
6. THE Radar_Update SHALL give each brute the label "B".
7. WHEN the yaw of the View changes, THE next Radar_Update SHALL contain angles recomputed from the new yaw, so that each point's angle equals the Zombie's world bearing minus the new yaw, modulo 360.
8. WHEN the Phase leaves `playing`, THE Phone_Link SHALL send no further Radar_Updates.
9. IF a Radar_Update fails to send, THEN THE Phone_Link SHALL keep the Game running, SHALL NOT retry the failed update, and SHALL send the next Radar_Update at its next scheduled interval.
10. WHILE the Phase is `playing`, THE HUD SHALL show a radar that uses the same Radar_Range, the same heading (current yaw), and the same angle convention as the Radar_Update, and that is refreshed at least once per rendered frame.

### Requirement 12: Feedback on the phone

**User Story:** As a player, I want my phone to buzz, flash and beep at key moments, so that the game feels physical.

#### Acceptance Criteria

1. WHEN a Shot is accepted, THE Phone_Link SHALL send one haptic Feedback_Message with a vibration pattern of total duration 1 to 50 ms to the Phone.
2. WHEN a Hit kills a Zombie, THE Phone_Link SHALL send one haptic Feedback_Message whose vibration pattern differs from the pattern sent for a Shot and has a total duration of 51 to 200 ms.
3. WHEN the Player takes damage, THE Phone_Link SHALL send one visual Feedback_Message requesting a red flash of 100 to 500 ms and one haptic Feedback_Message to the Phone.
4. WHEN a Wave starts, THE Phone_Link SHALL send one haptic Feedback_Message, one visual Feedback_Message and one audio Feedback_Message to the Phone.
5. WHEN the Phase becomes `over`, THE Phone_Link SHALL send one haptic Feedback_Message with a vibration pattern of total duration 500 to 1000 ms, one visual Feedback_Message and one audio Feedback_Message to the Phone.
6. WHEN several haptic-triggering events occur in the same frame, THE Phone_Link SHALL send exactly one haptic Feedback_Message for that frame, selected by the priority game over, damage, kill, hit, shot (highest first), and SHALL send no haptic Feedback_Message for the lower-priority events of that frame.
7. WHERE the haptics Setting is off, THE Phone_Link SHALL send no haptic Feedback_Message.
8. WHERE the sound Setting is off, THE Phone_Link SHALL send no audio Feedback_Message.
9. WHERE Reduced_Effects is on, THE Phone_Link SHALL send no visual Feedback_Message that requests a flash.
10. IF a Feedback_Message fails to send, THEN THE Phone_Link SHALL discard that message without retrying, keep the Game running with its state unchanged, and attempt the Feedback_Message for the next triggering event.
11. THE Phone_Link SHALL include the `deviceId` of the connected Phone in every Feedback_Message it sends.

### Requirement 13: Desktop HUD

**User Story:** As a player, I want a clear heads-up display on the desktop, so that I can see my state at a glance.

#### Acceptance Criteria

1. WHILE the Phase is `playing` and the Game is not Paused, THE HUD SHALL show health as a bar and as a whole number from 0 to 100, the score, the best score, the Wave number, the count of Zombie_Alive entities, the Magazine contents as current rounds and Magazine capacity, a reload indicator, and the radar.
2. WHILE the Phase is `playing`, THE HUD SHALL show a crosshair at the center of the screen.
3. WHEN the Player takes damage, THE HUD SHALL show a red damage vignette that starts at its full opacity and fades to fully transparent within 1 second.
4. WHEN a Shot hits a Zombie and the Hit does not kill it, THE HUD SHALL show a hit marker at the crosshair.
5. WHEN a Hit kills a Zombie, THE HUD SHALL show a kill marker at the crosshair, and IF the Hit is a Headshot, THEN THE HUD SHALL show a Headshot marker that is visually distinct from the hit marker and the non-Headshot kill marker.
6. WHEN a Hit kills a Zombie, THE HUD SHALL add one entry to the Kill_Feed showing the points earned for that kill.
7. WHILE the Kill_Feed holds entries, THE HUD SHALL show at most 4 entries, SHALL remove each entry 3 seconds after it was added, and IF a fifth entry is added, THEN THE HUD SHALL remove the oldest entry.
8. WHEN a Wave starts, THE HUD SHALL show a banner with the Wave number for 2.4 seconds.
9. WHEN a Wave is cleared, THE HUD SHALL show a Wave-cleared banner for 2.6 seconds.
10. WHILE the health is below 30 percent, THE HUD SHALL show the health bar in a warning color that differs from the bar color used at 30 percent or above.
11. WHILE the Intermission is running, THE HUD SHALL show the whole number of seconds remaining until the next Wave, updated at least once per second.
12. WHILE the weapon is reloading, THE HUD SHALL show the text "RELOADING".
13. WHILE Reduced_Effects is on, THE HUD SHALL show no camera shake and no full-screen flash, and WHEN the Player takes damage, THE HUD SHALL still show the damage vignette at a lower peak opacity than when Reduced_Effects is off.

### Requirement 14: Start, pause, game over and restart

**User Story:** As a player, I want to start, pause and restart the game clearly, so that I never lose a run because my phone dropped.

#### Acceptance Criteria

1. WHEN the Player presses START on the Phone, clicks the desktop start button or presses Enter while the Phase is `lobby`, THE Game_Session SHALL start a run and set the Phase to `playing` within 100 milliseconds of the input being received.
2. WHEN a Phone that had connected disconnects while the Phase is `playing`, THE Game_Session SHALL set the Game to Paused and THE Pairing_Screen SHALL show a message that the Phone disconnected and a QR code for a new pairing, within 1 second of the disconnect being detected.
3. WHILE the Game is Paused, THE Game_Rules SHALL advance the game time by 0 milliseconds, spawn 0 Zombies and move 0 Zombies.
4. WHEN a Phone connects while the Game is Paused because of a disconnect, THE Game_Session SHALL end the Paused state and resume with the Zombies, health, Magazine, score, kills, headshots and Wave unchanged from the moment the Game was paused.
5. WHEN the Player presses the key `Escape` or `P` while the Phase is `playing` or the Game is Paused by the Player, THE Game_Session SHALL toggle the Paused state, and THE HUD SHALL show a pause screen with a "Resume" button while the Game is Paused by the Player and hide the pause screen when the Paused state ends.
6. WHEN the Phase becomes `over`, THE Game_Session SHALL show a game-over screen with the final score, the best score, the Wave reached, the kills and the headshots.
7. IF the final score of a run is greater than the best score stored before that run, THEN THE Game_Session SHALL show "NEW BEST!" on the game-over screen and store the final score as the new best score.
8. WHEN the Player presses PLAY AGAIN on the Phone or the key Enter 1.2 seconds or more after the Phase became `over`, THE Game_Session SHALL start a new run and set the Phase to `playing`.
9. IF the Player presses PLAY AGAIN on the Phone or the key Enter less than 1.2 seconds after the Phase became `over`, THEN THE Game_Session SHALL ignore the press and keep the Phase as `over`.
10. WHEN a new run starts, THE Game_Rules SHALL remove all Zombies, restore health and Magazine to their starting values, set score, kills and headshots to 0, and keep the best score and the Settings unchanged.
11. WHEN a new run starts, THE Phone_Link SHALL set the Phone mode to `play`, and WHEN the run ends, THE Phone_Link SHALL set the Phone mode to `over`.

### Requirement 15: Comfort and accessibility settings

**User Story:** As a player, I want to adjust sensitivity, sound, haptics and effects, so that the game is comfortable for me.

#### Acceptance Criteria

1. THE Pairing_Screen and the pause screen SHALL each offer a sensitivity slider with a minimum of 0.3, a maximum of 3.0 and a step of 0.1, a flip-left-and-right switch, a flip-up-and-down switch, a sound switch, a haptics switch and a Reduced_Effects switch.
2. WHEN the Player changes a Setting, THE Game_Session SHALL apply the new value no later than the next rendered frame and SHALL store the Settings.
3. IF the Player sets the sensitivity to a value outside 0.3 to 3.0 or not on a 0.1 step, THEN THE Game_Session SHALL clamp the value to the range 0.3 to 3.0, round it to the nearest 0.1 and keep the clamped value as the Setting.
4. WHILE the sound Setting is off, THE Game_Session SHALL play no desktop sound.
5. WHILE the Player has not yet clicked, pressed a key or touched the page, THE HUD SHALL show the hint "Click anywhere to turn sound on".
6. WHEN the Player first clicks, presses a key or touches the page, THE HUD SHALL remove the hint "Click anywhere to turn sound on" within 1 frame.
7. IF stored Settings are missing, are not valid JSON or fail validation against the Settings schema, THEN THE Game_Session SHALL use the default Settings: sensitivity 1, no axis inversion, sound on, haptics on, Reduced_Effects off, best score 0, and SHALL NOT report an error to the Player.
8. IF the storage is unavailable or full, THEN THE Game_Session SHALL continue to play with the Settings held in memory and SHALL apply every later Setting change in memory.
9. FOR ALL valid Settings objects, THE Settings parser SHALL accept the output of the Settings printer and return a Settings object equal to the original.

### Requirement 16: Zombie theme and framework boundaries

**User Story:** As a maintainer, I want the zombie game to stay in the app, so that the framework stays generic.

#### Acceptance Criteria

1. THE Game SHALL display the exact title text "ZOMBIE SURVIVAL" on the Pairing_Screen, on the game-over screen and as the browser page title.
2. THE Game SHALL display at least one zombie-themed text string (a string containing the word "zombie" in any letter case) on each of the Pairing_Screen and the game-over screen, in addition to the title.
3. THE Game SHALL import only from the public exports of `@motionflow/core`, `@motionflow/core/controller`, `@motionflow/core/qr`, `@motionflow/protocol`, `@motionflow/controller-ui` and `@motionflow/sensors`, and from third-party dependencies already declared in the app's `package.json`.
4. THE Game SHALL contain zero import statements that resolve into the `src` directory of another workspace or into a deep path outside a package's `exports` map.
5. THE `packages/core`, `packages/protocol` and `services/relay` workspaces SHALL contain zero case-insensitive occurrences of each of the terms `haunted`, `ghost`, `horror`, `spooky`, `monster` and `survival` in all files, after this feature is complete.
6. IF the Game requires a change to `packages/core`, `packages/protocol` or `services/relay`, THEN THE change SHALL contain zero occurrences of the terms listed in criterion 5 or of any zombie term, and every symbol exported before the change SHALL remain exported with an unchanged signature.
7. THE Game SHALL add zero new entries to the `dependencies` and `devDependencies` of any `package.json` beyond those already declared by the app and those allowed in the coding standards.
8. WHEN `pnpm lint`, `pnpm typecheck` and `pnpm test` are each run from the repository root after this feature is complete, THE build tooling SHALL exit with code 0 for each command.
9. IF `pnpm lint` finds a forbidden term in `packages/core`, `packages/protocol` or `services/relay`, or a disallowed import in an app, THEN THE `pnpm lint` command SHALL exit with a non-zero code and print the offending file path and the term or import.

### Requirement 17: Input validation at trust boundaries

**User Story:** As a maintainer, I want every value from the phone or storage to be validated, so that malformed data cannot break the game.

#### Acceptance Criteria

1. WHEN an input event arrives from the Phone, THE Phone_Link SHALL read only the payload fields that the Game uses and ignore all other fields.
2. IF a payload field that the Game uses is missing, is not a number, is NaN, or is Infinity or -Infinity, THEN THE Phone_Link SHALL substitute 0 for that field, leave the View unchanged for that field, and continue processing the remaining fields of the same event.
3. IF an input event arrives with a `deviceId` that does not equal the `deviceId` of the connected Phone, THEN THE Phone_Link SHALL discard the event without changing the View, the Game state or the connection state.
4. IF an input event arrives while no Phone is connected, THEN THE Phone_Link SHALL discard the event without changing the View or the Game state.
5. WHEN the Game loads Settings from storage, THE Game SHALL parse the stored value with a Zod schema before any Settings value is used.
6. IF stored Settings are missing, are not valid JSON, or fail the Zod schema, THEN THE Game SHALL use the default Settings, SHALL NOT use any value from the invalid stored data, and SHALL continue to start without an error dialog or crash.
7. THE Game SHALL write no pairing token, host credential or reconnect secret to the console, to the page text or to storage.

### Requirement 18: Testability

**User Story:** As a maintainer, I want the game rules to be pure and covered by property-based tests, so that rule changes are safe.

#### Acceptance Criteria

1. THE Game_Rules SHALL take the time step and the random source as arguments and SHALL use no DOM, no three.js, no timers and no global random function.
2. THE Game_Session SHALL accept an injected clock, random source, Host_SDK factory, QR function and sound object, and SHALL use no real clock, no global random function and no real Host_SDK, QR or sound implementation when all five are injected.
3. THE Game SHALL have at least one unit test for each of the Game_Session, the Phone_Link, the layouts and the Settings, stored next to the code under test as `*.test.ts` files.
4. THE Game SHALL have fast-check property tests in `tests/properties` for each of the following properties 1 to 13, with each property test running at least 100 iterations, carrying the comment `// Feature: zombie-survival-game, Property N: <title>` where N is the property number and title is the property name below, and carrying a `**Validates: Requirements ...**` line listing at least one requirement number:
   1. Spawn placement: every spawned Zombie lies in the Spawn_Ring, and the number of Zombie_Alive entities never exceeds 12.
   2. Look bounds: after any sequence of Look_Input values, pitch is within -35 to 35 degrees inclusive and yaw is at least 0 and less than 360 degrees.
   3. Hit detection: a Shot hits a Zombie if and only if it meets the selection rule in Requirement 6, and hits the nearest such Zombie.
   4. Ammo invariant: the Magazine stays between 0 and 8 inclusive under any sequence of fire, reload and step calls.
   5. Damage invariant: health stays between 0 and 100 inclusive, and the Phase is `over` if and only if health is 0.
   6. Scoring monotonicity: score, kills and headshots never decrease, and each Hit and kill adds the points specified in Requirement 9.
   7. Wave progression: Wave size strictly increases with the Wave number, and a cleared Wave is followed by the next Wave after the Intermission duration has elapsed and not before.
   8. Radar mapping: the Radar_Update angle for any Zombie equals its bearing minus the yaw, modulo 360, and the point distance equals its distance divided by the Radar_Range.
   9. Radar rate: over any sequence of frames, Radar_Updates are at most 10 in any 1-second window, and no gap between consecutive Radar_Updates exceeds 0.15 seconds plus one frame duration.
   10. Haptic priority: for any set of events in one frame, at most one haptic Feedback_Message is sent, and that message is the one with the highest priority in the defined priority order.
   11. Determinism: two runs with the same seed and the same sequence of inputs produce deeply equal Game_Rules state after every step.
   12. Settings round trip: parsing a printed Settings object returns an object deeply equal to the original, and for arbitrary stored text of any content the parser returns a result without throwing.
   13. Paused invariance: applying any sequence of time steps while the Game is Paused leaves the Game_Rules state deeply equal to the state before the steps.
5. THE Game SHALL have a unit test for each of these example cases: a walker killed by two body shots, a Headshot on a walker, a miss to the side, a dry fire, a restart delay of 1.2 seconds, a phone disconnect pausing the game, and the Look_Joystick fallback.
6. THE tests SHALL advance time only through Vitest fake timers or the injected clock, and SHALL contain no real-time waits (no `setTimeout`-based sleeps or polling on wall-clock time).
7. IF a property test finds a counterexample, THEN THE test run SHALL fail and report the failing seed and the shrunk input.
