# Requirements Document

## Introduction

This feature adds a new desktop application, `apps/midnight-wrap`, that shows a detailed, customizable 3D sneaker on a studio pedestal and uses a paired phone as an adaptive controller. The desktop page renders the sneaker with React, TypeScript, React Three Fiber and Three.js. The user scans the MotionFlow pairing QR code with a phone, and the phone then offers three modes that the user can switch between without reconnecting:

- **Explore**: rotate the product by turning the phone, orbit the camera with a joystick, zoom with a slider, and reset or focus the camera with buttons.
- **Customize**: choose a part, a color, a material preset, a roughness value and a lighting setup. Every change appears on the desktop model in real time.
- **Inspect**: when the user selects a part on the desktop, the phone receives that part's metadata and shows the controls that apply to that part. The user can also explode the product and reset it.

The app is independent of `apps/haunted-survival`. Both apps use the same `@motionflow/core` host SDK, the same relay and the same unchanged `controller` phone app. Nothing in `packages/*`, `services/relay` or `controller` changes.

### Constraints taken from the existing repository

These facts shape the requirements. They come from `packages/protocol/src/layout.ts`, `packages/protocol/src/feedback.ts`, `packages/core/src/types.ts` and the existing specs `controller-input-modes` and `zombie-survival-game`.

- **Layout components.** A Layout contains 1 to 16 non-overlapping Components of type `button`, `joystick`, `slider`, `keypad`, `radar` or `motion`, and at most 16384 bytes of JSON. A button label has at most 32 characters. A keypad key label has at most 8 characters. A keypad has at most 20 keys. There is no color-swatch, text, pinch or initial-value Component.
- **Host to phone channel.** The host can send only Layouts (`setLayout`, `registerMode`, `setMode`) and Feedback_Messages (`haptic`, `visual` with `flash`, `pulse` or `text` of at most 64 characters, `audio`, `radar`). The host cannot send arbitrary data. Part metadata therefore reaches the phone as Layout labels and visual text.
- **Phone to host channel.** Inputs are `<id>.down` and `<id>.up` for buttons, `{x, y}` for joysticks, a number for sliders, a key id for keypads, and `tilt` (`{pitch, roll}`) or `gyroscope` (`{x, y, z}`) samples from Motion_Source Components. The Controller_App sends at most 40 inputs per second and owns the "Enable motion" permission prompt.
- **Mode tagging.** The host SDK discards an input tagged with a mode name that differs from the active mode.

### Assumptions

- The sneaker is built from geometry in code, with no external model or texture files, so the app has no asset-loading dependency.
- Color swatches on the phone are keypad keys labeled with short color names, because the public Layout has no swatch Component.
- Pinch zoom on the phone is not available, because the Controller_App has no pinch gesture. The zoom slider replaces it. Wheel and pinch on the desktop trackpad remain available.
- Selecting a part on the desktop switches the phone's controls automatically only while the phone is in Inspect mode. In the other two modes the phone receives a short notice and the Customize target part changes. The user's chosen mode is never changed without a user action.
- The app uses the dev port of the existing demo (`DEMO_PORT`, default 5174), as `apps/haunted-survival` does, so the relay origin list needs no change. The two apps therefore cannot run at the same time with default settings.

## Glossary

- **Product_Viewer**: The desktop application in `apps/midnight-wrap`, including its 3D scene, its interface panels and its phone link.
- **Host_SDK**: The desktop-side API in `@motionflow/core` (`createMotion`, `registerMode`, `setMode`, `setLayout`, `feedback`, `on`).
- **Controller_App**: The unchanged phone web app in `controller` that renders the Layout it receives and sends inputs.
- **Phone**: The smartphone paired with the Product_Viewer.
- **User**: The person using the Product_Viewer on the desktop and the Phone.
- **Phone_Link**: The module of the Product_Viewer that connects to the Host_SDK: pairing, modes, input handling and feedback.
- **Pairing_Panel**: The desktop panel that shows the QR code, the countdown, the connection state and error messages.
- **Connection_State**: One of `starting`, `waiting`, `connected`, `reconnecting` or `error`, as shown on the Pairing_Panel.
- **Scene**: The 3D view that contains the Sneaker_Model, the Pedestal, the Lighting_Rig and the Camera.
- **Sneaker_Model**: The 3D sneaker made of the Parts.
- **Part**: A selectable component of the Sneaker_Model. The Parts are `upper`, `toe_cap`, `heel_counter`, `tongue`, `laces`, `midsole` and `outsole`.
- **Part_Metadata**: For one Part: its id, its display name of at most 24 characters, a description of at most 120 characters, its allowed Material_Presets, its allowed roughness range, and its explode direction.
- **Pedestal**: The round studio platform on which the Sneaker_Model stands, with a studio backdrop.
- **Lighting_Rig**: The lights and the environment reflection map of the Scene.
- **Lighting_Preset**: One of `studio`, `warm` or `cool`. Each sets the Lighting_Rig colors.
- **Light_Intensity**: A number from 0 to 2 in steps of 0.1 that scales the Lighting_Rig. The default is 1.
- **Light_Angle**: The direction of the key light around the Pedestal, in whole degrees from 0 to 345 in steps of 15. The default is 45.
- **Camera**: The viewpoint of the Scene, described by azimuth, polar angle, distance and target point.
- **Zoom_Value**: A whole number from 0 to 100 that maps linearly to a Camera distance from 8 world units (0) to 2 world units (100).
- **Color_Swatch**: One of eight named colors: `white`, `black`, `red`, `blue`, `green`, `sand`, `orange`, `grey`.
- **Material_Preset**: One of `leather`, `suede`, `mesh`, `rubber`, `metallic`. Each sets a base roughness and metalness.
- **Roughness**: A number from 0 to 1 in steps of 0.05 that overrides the roughness of a Material_Preset on one Part.
- **Part_Style**: The Color_Swatch, Material_Preset and Roughness of one Part.
- **Product_State**: The single source of truth held by the Product_Viewer: the Part_Style of every Part, the Lighting_Preset, the Light_Intensity, the Light_Angle, the selected Part (or none), the Explode_Factor and the Viewer_Mode.
- **Explode_Factor**: A number from 0 to 1. At 0 the Parts are assembled. At 1 each Part is displaced by 1.0 world unit along its explode direction.
- **Viewer_Mode**: One of `explore`, `customize` or `inspect`.
- **Mode_Switcher**: A keypad present in every phone Layout with the keys `explore`, `customize` and `inspect`, labeled "Explore", "Custom" and "Inspect".
- **Motion_Sample**: One `tilt` or `gyroscope` input from the Phone.
- **Touch_Fallback**: The Explore Layout variant that rotates the Sneaker_Model with a joystick instead of Motion_Samples.
- **Echo**: A Feedback_Message that shows the current value of a change on the Phone, because a Layout cannot display values.
- **Tip**: A short text of at most 90 characters that explains how to use the Product_Viewer or the Phone.
- **Saved_Configuration**: The JSON document stored in `localStorage` under the key `product-viewer.config` that holds every Part_Style, the Lighting_Preset, the Light_Intensity, the Light_Angle, the motion sensitivity and the tip settings.
- **Config_Parser**: The Zod-based function that turns stored text into a Saved_Configuration.
- **Config_Printer**: The function that turns a Saved_Configuration into stored text.
- **Boundary_Lint**: The `pnpm lint` check that enforces import and dependency rules.

## Requirements

### Requirement 1: Pair a phone and show the connection state

**User Story:** As a user, I want to scan a QR code and see whether my phone is connected, so that I can start controlling the sneaker without installing anything.

#### Acceptance Criteria

1. WHEN the Product_Viewer page opens, THE Phone_Link SHALL call `start()` on the Host_SDK exactly once, and WHEN `start()` resolves with a Pairing_URL, THE Pairing_Panel SHALL show a QR code that encodes the Pairing_URL within 500 ms.
2. WHILE the Connection_State is `waiting`, THE Pairing_Panel SHALL show the whole number of seconds until the Pairing_URL expires, rounded up, and SHALL update the number every 1 second.
3. WHEN the Pairing_URL expires and no Phone is connected, THE Phone_Link SHALL request a new Pairing_URL, and THE Pairing_Panel SHALL show a QR code for the new Pairing_URL within 500 ms of its arrival.
4. WHEN a Phone connects, THE Pairing_Panel SHALL set the Connection_State to `connected`, hide the QR code and the countdown, and show the text "Phone connected" within 500 ms.
5. WHILE a Phone is connected, THE Phone_Link SHALL accept input only from that Phone and SHALL discard input from any other device without changing the Product_State.
6. IF the Host_SDK reports an error or `start()` fails, THEN THE Pairing_Panel SHALL set the Connection_State to `error`, hide the QR code, show a message that states the failure reason, and show a "Try again" button.
7. WHEN the User activates the "Try again" button, THE Phone_Link SHALL discard the failed session, call `start()` once, and THE Pairing_Panel SHALL clear the error message and show the new QR code once `start()` resolves.
8. THE Product_Viewer SHALL keep the Pairing_URL, the pairing token and any credential out of log output, out of the page URL and out of any stored value.
9. WHERE the User has connected a Phone, THE Pairing_Panel SHALL stay available through a "Phone" button on the desktop interface so that the User can see the Connection_State at any time.

### Requirement 2: Studio scene and realistic lighting

**User Story:** As a user, I want the sneaker to sit on a studio pedestal with believable lighting, so that materials and colors look realistic.

#### Acceptance Criteria

1. THE Scene SHALL show the Sneaker_Model standing on the Pedestal in front of a studio backdrop, using React Three Fiber and Three.js.
2. THE Lighting_Rig SHALL contain one key light, one fill light, one rim light and an image-based environment reflection map generated in code.
3. THE Scene SHALL render with physically based materials, sRGB output and filmic tone mapping.
4. THE Scene SHALL cast a soft shadow of the Sneaker_Model onto the Pedestal.
5. WHEN the Light_Intensity changes, THE Lighting_Rig SHALL scale the light output of the key, fill and rim lights by the new value within one rendered frame.
6. WHEN the Light_Angle changes, THE Lighting_Rig SHALL move the key light to the new azimuth around the Pedestal within one rendered frame.
7. WHEN the Lighting_Preset changes, THE Lighting_Rig SHALL apply the colors of the new Lighting_Preset within one rendered frame.
8. WHEN the browser window is resized, THE Scene SHALL update the canvas size and the Camera aspect ratio within one rendered frame.
9. THE Scene SHALL cap the device pixel ratio at 2.
10. IF WebGL is unavailable or the Scene fails to start, THEN THE Product_Viewer SHALL show a message that states WebGL is required and SHALL keep the Pairing_Panel usable.
11. WHEN the Product_Viewer page unloads or the Scene unmounts, THE Scene SHALL dispose every geometry, material, texture and render target it created.

### Requirement 3: Detailed sneaker model and parts catalog

**User Story:** As a user, I want a detailed sneaker made of distinct parts, so that I can customize each part separately.

#### Acceptance Criteria

1. THE Sneaker_Model SHALL consist of exactly seven Parts with the ids `upper`, `toe_cap`, `heel_counter`, `tongue`, `laces`, `midsole` and `outsole`.
2. THE Sneaker_Model SHALL be built from geometry created in code, without loading any model or texture file.
3. THE Product_Viewer SHALL define Part_Metadata for each Part, and THE Part_Metadata of each Part SHALL list at least one allowed Material_Preset and a roughness range that lies within 0 to 1.
4. THE Part_Metadata of the `outsole` SHALL allow only the `rubber` Material_Preset.
5. THE Part_Metadata of the `laces` SHALL allow only the `mesh` and `rubber` Material_Presets.
6. THE Product_Viewer SHALL define a default Part_Style for each Part, and each default Part_Style SHALL use an allowed Material_Preset and a Roughness inside the allowed range of that Part.
7. WHEN a Part_Style changes, THE Scene SHALL show the new color, material and Roughness on that Part and on no other Part within one rendered frame.
8. FOR ALL valid Part_Styles applied to a Part, the Scene SHALL keep the Part's geometry and position unchanged (invariant).

### Requirement 4: Smooth camera and desktop orbit

**User Story:** As a user, I want smooth orbit, zoom and focus controls on the desktop, so that I can inspect the sneaker from every side.

#### Acceptance Criteria

1. WHEN the User drags on the Scene with the pointer, THE Camera SHALL orbit around the Camera target with damping, so that motion eases to a stop within 1000 ms after the pointer is released.
2. WHEN the User uses the mouse wheel or a trackpad pinch on the Scene, THE Camera SHALL change its distance and SHALL keep the distance between 2 and 8 world units inclusive.
3. THE Camera SHALL keep the polar angle between 10 and 100 degrees inclusive, so that the Camera stays above the underside of the Pedestal.
4. WHEN the Zoom_Value changes, THE Camera SHALL set its distance to 8 minus 6 times the Zoom_Value divided by 100 world units.
5. WHEN the Camera distance changes by any source, THE Product_Viewer SHALL update the Zoom_Value shown on the desktop interface within one rendered frame.
6. WHEN a camera reset is requested from the desktop or the Phone, THE Camera SHALL return to its default azimuth, polar angle, distance and target within 600 ms, and THE Product_Viewer SHALL reset the product rotation set by the Phone to 0 degrees.
7. WHEN a camera focus is requested while a Part is selected, THE Camera SHALL move its target to the center of that Part and its distance to 3 world units within 600 ms.
8. IF a camera focus is requested while no Part is selected, THEN THE Product_Viewer SHALL leave the Camera unchanged and show the notice "Select a part first" on the desktop for 2000 ms.
9. WHERE the User has enabled reduced motion in the operating system, THE Camera SHALL apply resets and focus changes within one rendered frame without animation and THE Scene SHALL not auto-rotate.
10. WHILE the Product_Viewer has received no pointer input and no Phone input for 8 seconds and reduced motion is not enabled, THE Scene SHALL rotate the Sneaker_Model about the vertical axis at 12 degrees per second, and WHEN any pointer or Phone input arrives, THE Scene SHALL stop that rotation within one rendered frame.

### Requirement 5: Select parts on the desktop

**User Story:** As a user, I want to click a part of the sneaker to select it, so that I can see and change that part.

#### Acceptance Criteria

1. WHEN the User clicks a Part in the Scene without dragging more than 4 pixels, THE Product_Viewer SHALL set the selected Part in the Product_State to that Part.
2. WHEN the User clicks the Pedestal, the backdrop or empty space without dragging more than 4 pixels, THE Product_Viewer SHALL clear the selected Part.
3. WHILE the pointer is over a Part, THE Scene SHALL show a hover highlight on that Part and THE Product_Viewer SHALL show the display name of that Part next to the pointer.
4. WHILE a Part is selected, THE Scene SHALL show a selection outline or emissive highlight on that Part that differs visibly from the hover highlight.
5. THE Product_Viewer SHALL list the seven Parts in a desktop panel, and WHEN the User activates a list entry by pointer or keyboard, THE Product_Viewer SHALL select that Part.
6. WHEN the User presses the Escape key, THE Product_Viewer SHALL clear the selected Part.
7. WHEN the selected Part changes, THE Product_Viewer SHALL show the Part_Metadata of the selected Part in a desktop panel within one rendered frame.
8. WHEN the Phone selects a Part, THE Product_Viewer SHALL apply the selection exactly as a desktop selection (criteria 1, 4 and 7).

### Requirement 6: Desktop configurator panel and product state

**User Story:** As a user, I want to configure the sneaker from the desktop as well as the phone, so that I can use either device.

#### Acceptance Criteria

1. THE Product_Viewer SHALL provide desktop controls for the Color_Swatch, the Material_Preset and the Roughness of the selected Part, for the Lighting_Preset, the Light_Intensity and the Light_Angle, and for the Explode_Factor.
2. THE Product_Viewer SHALL hold exactly one Product_State, and THE desktop controls, the Scene and the Phone_Link SHALL all read and write that Product_State.
3. WHEN a control value changes by any source, THE Product_Viewer SHALL update every desktop control that shows that value within one rendered frame.
4. WHILE no Part is selected, THE Product_Viewer SHALL disable the Part_Style controls on the desktop and show the text "Select a part to edit it".
5. WHILE a Part is selected, THE Product_Viewer SHALL enable only the Material_Presets that the Part_Metadata allows, and SHALL limit the Roughness control to the allowed roughness range of that Part.
6. WHEN a Material_Preset is applied to a Part and the current Roughness lies outside that Part's allowed range, THE Product_Viewer SHALL set the Roughness to the nearest value of the allowed range.
7. WHEN the User activates "Reset part", THE Product_Viewer SHALL restore the default Part_Style of the selected Part.
8. WHEN the User activates "Reset all", THE Product_Viewer SHALL restore every default Part_Style, the default lighting, an Explode_Factor of 0 and the default Camera.
9. WHEN two sources change the same value within the same rendered frame, THE Product_Viewer SHALL keep the value that arrived last.
10. THE Product_Viewer SHALL show the current Viewer_Mode and the Connection_State on the desktop interface at all times.

### Requirement 7: Saved configuration and its parser

**User Story:** As a user, I want my sneaker design to be restored when I reopen the page, so that I do not lose my work.

#### Acceptance Criteria

1. WHEN the Product_State changes in a Part_Style, the Lighting_Preset, the Light_Intensity or the Light_Angle, THE Product_Viewer SHALL write the Saved_Configuration to `localStorage` within 1000 ms, and WHEN several changes occur within 300 ms, THE Product_Viewer SHALL write once with the latest values.
2. WHEN the Product_Viewer page opens, THE Config_Parser SHALL read the Saved_Configuration and THE Product_Viewer SHALL apply it before the first rendered frame of the Sneaker_Model.
3. THE Config_Parser SHALL validate stored text with Zod, SHALL strip unknown fields, and SHALL treat the stored text as untrusted.
4. IF the stored text is missing, is not valid JSON, or fails validation, THEN THE Config_Parser SHALL return the default configuration and THE Product_Viewer SHALL continue without an error dialog.
5. IF one Part_Style in the stored text is invalid, THEN THE Config_Parser SHALL use the default Part_Style for that Part and SHALL keep the valid values of the other Parts.
6. IF a stored Part_Style uses a Material_Preset that the Part_Metadata does not allow, or a Roughness outside the allowed range, THEN THE Config_Parser SHALL replace that Part_Style with the default Part_Style of that Part.
7. IF `localStorage` is unavailable or a write fails, THEN THE Product_Viewer SHALL continue to run with the in-memory Product_State.
8. THE Config_Printer SHALL turn a Saved_Configuration into text that the Config_Parser accepts.
9. FOR ALL valid Saved_Configurations, parsing the printed text SHALL produce a Saved_Configuration equal to the original (round-trip property).
10. FOR ALL stored text values, THE Config_Parser SHALL return a Saved_Configuration in which every Part_Style is valid for its Part (invariant).
11. THE Saved_Configuration SHALL contain no Pairing_URL, no pairing token, no device id and no credential.

### Requirement 8: Adaptive phone modes and switching without reconnection

**User Story:** As a user, I want to switch between Explore, Customize and Inspect on my phone, so that the controller shows the controls I need right now.

#### Acceptance Criteria

1. WHEN the Product_Viewer starts, THE Phone_Link SHALL register the Layouts for `explore`, `customize` and `inspect` with the Host_SDK before the first Phone joins.
2. THE Phone_Link SHALL use only Layouts that pass the Layout schema and have at most 16 Components with no overlapping Component rectangles and every rectangle inside the bounds 0 to 1.
3. THE Phone_Link SHALL include the Mode_Switcher in the Layout of every Viewer_Mode, and THE Mode_Switcher SHALL have a width of at least 0.9 and a height of at least 0.1, as fractions of the Layout width and height.
4. WHEN a Phone joins, THE Phone_Link SHALL send the Layout of the current Viewer_Mode to that Phone within 500 ms of the join, and THE initial Viewer_Mode SHALL be `explore`.
5. WHEN the Phone presses a key of the Mode_Switcher, THE Phone_Link SHALL set the Viewer_Mode to that key's mode and send that mode's Layout to the Phone within 300 ms, without a new `session.join` and without a new WebSocket connection.
6. WHEN the User selects a Viewer_Mode on the desktop, THE Phone_Link SHALL set the Viewer_Mode and send that mode's Layout to the connected Phone within 300 ms.
7. WHEN the Viewer_Mode changes, THE Phone_Link SHALL reset every held phone control state used by the previous mode, including any joystick direction, so that no stale joystick direction keeps moving the Camera.
8. IF the Host_SDK throws when the Phone_Link sets a Layout, THEN THE Phone_Link SHALL keep the previous Viewer_Mode and Layout, and THE Product_Viewer SHALL show the notice "Phone mode could not change" on the desktop for 3000 ms.
9. THE Product_Viewer SHALL show on the desktop the current Viewer_Mode within 500 ms of every Viewer_Mode change.
10. WHEN the Phone sends an input that the active Viewer_Mode does not define, THE Phone_Link SHALL discard it without changing the Product_State.

### Requirement 9: Explore mode

**User Story:** As a user, I want to turn the sneaker by turning my phone and to orbit and zoom the camera by touch, so that I can look at it from any angle.

#### Acceptance Criteria

1. THE `explore` Layout SHALL contain a tilt or gyroscope Motion_Source, one orbit joystick, one zoom slider with the range 0 to 100 and the step 1, a "Reset" button, a "Focus" button, a "Center" button and the Mode_Switcher.
2. WHILE the Viewer_Mode is `explore` and Motion_Samples arrive from the Phone, THE Scene SHALL rotate the Sneaker_Model by the device rotation multiplied by the motion sensitivity, so that turning the Phone clockwise as seen from above turns the Sneaker_Model clockwise.
3. THE Product_Viewer SHALL keep the product pitch between -45 and 45 degrees inclusive and SHALL wrap the product yaw into 0 (inclusive) to 360 (exclusive) degrees.
4. THE Product_Viewer SHALL provide a motion sensitivity setting from 0.25 to 2.0 in steps of 0.25, with the default 1.0, on the desktop interface.
5. WHILE the orbit joystick is held away from its center, THE Camera SHALL change its azimuth and polar angle at a rate of up to 90 degrees per second at full deflection, in proportion to the deflection, and SHALL stop within 100 ms of the joystick returning to the center or of the Viewer_Mode changing.
6. WHEN the zoom slider sends a value, THE Product_Viewer SHALL set the Zoom_Value to that value rounded to a whole number and limited to 0 to 100.
7. WHEN the Phone presses "Reset", THE Product_Viewer SHALL perform the camera reset of Requirement 4 criterion 6.
8. WHEN the Phone presses "Focus", THE Product_Viewer SHALL perform the camera focus of Requirement 4 criteria 7 and 8.
9. WHEN the Phone presses "Center", THE Product_Viewer SHALL treat the most recent Motion_Sample as the neutral orientation, so that the product rotation offset derived from motion is 0 degrees immediately afterwards.
10. WHEN the Phone presses "Center" before any Motion_Sample has arrived, THE Product_Viewer SHALL leave the product rotation unchanged and show the Echo "No motion yet".
11. FOR ALL joystick inputs with x and y in the range -1 to 1, THE Camera polar angle SHALL stay within the range of Requirement 4 criterion 3 and the Camera distance SHALL stay within the range of Requirement 4 criterion 2 (invariant).

### Requirement 10: Customize mode

**User Story:** As a user, I want to pick a part, a color, a material and lighting from my phone and see the sneaker change at once, so that I can design the sneaker without touching the desktop.

#### Acceptance Criteria

1. THE `customize` Layout SHALL contain a part keypad with seven keys, a color keypad with eight keys labeled with the Color_Swatch names, a material keypad with five keys, a Roughness slider with the range 0 to 1 and the step 0.05, a Light_Intensity slider with the range 0 to 2 and the step 0.1, a Light_Angle slider with the range 0 to 345 and the step 15, a Lighting_Preset keypad with three keys, and the Mode_Switcher.
2. WHEN the Phone presses a key of the part keypad, THE Product_Viewer SHALL select that Part as described in Requirement 5 criterion 8.
3. WHEN the Phone presses a key of the color keypad while a Part is selected, THE Product_Viewer SHALL set the Color_Swatch of that Part.
4. WHEN the Phone presses a key of the material keypad while a Part is selected and the Part_Metadata allows that Material_Preset, THE Product_Viewer SHALL set the Material_Preset of that Part.
5. IF the Phone presses a key of the material keypad for a Material_Preset that the selected Part does not allow, THEN THE Product_Viewer SHALL leave the Part_Style unchanged and send the Echo "Not available for this part".
6. WHEN the Phone sends a Roughness value while a Part is selected, THE Product_Viewer SHALL set the Roughness of that Part to the value limited to the allowed range of that Part.
7. IF the Phone sends a Part_Style change while no Part is selected, THEN THE Product_Viewer SHALL leave the Product_State unchanged and send the Echo "Select a part first".
8. WHEN the Phone sends a Light_Intensity, Light_Angle or Lighting_Preset change, THE Product_Viewer SHALL set that value in the Product_State, limited to its allowed range.
9. WHEN the Product_Viewer receives a Customize input from the Phone, THE Scene SHALL show the change within 100 ms of the Host_SDK delivering the input to the Phone_Link.
10. WHEN a slider sends its final value on release, THE Product_Viewer SHALL apply that final value, so that the last Roughness, Light_Intensity or Light_Angle shown on the desktop equals the last value the User chose.

### Requirement 11: Inspect mode with part metadata and exploded view

**User Story:** As a user, I want the phone to show controls that match the part I select on the desktop, so that I can inspect and adjust that part quickly.

#### Acceptance Criteria

1. WHEN the selected Part changes while the Viewer_Mode is `inspect`, THE Phone_Link SHALL send to the Phone a Layout that contains the controls that apply to that Part within 300 ms of the change.
2. THE inspect Layout for a Part SHALL contain a button whose label is the display name of the Part, a color keypad, an Explode_Factor slider with the range 0 to 1 and the step 0.05, a "Reset part" button, a "Reset view" button, previous-part and next-part buttons, and the Mode_Switcher.
3. WHERE the Part_Metadata of the selected Part allows more than one Material_Preset, THE inspect Layout for that Part SHALL contain a material keypad that has one key for each allowed Material_Preset and no key for any other Material_Preset.
4. WHERE the Part_Metadata of the selected Part allows exactly one Material_Preset, THE inspect Layout for that Part SHALL contain no material keypad.
5. WHERE the allowed roughness range of the selected Part has a width greater than 0, THE inspect Layout for that Part SHALL contain a Roughness slider limited to that range.
6. WHEN the selected Part changes while the Viewer_Mode is `inspect`, THE Phone_Link SHALL send an Echo of the Part_Metadata that shows the display name and the first 56 characters of the description, as a visual text of at most 64 characters, together with one haptic pulse of 30 ms.
7. WHILE the Viewer_Mode is `inspect` and no Part is selected, THE Phone_Link SHALL send a Layout that shows a button labeled "Tap a part on screen", the part keypad, the Explode_Factor slider, the "Reset view" button and the Mode_Switcher.
8. WHEN the selected Part changes while the Viewer_Mode is `explore` or `customize`, THE Phone_Link SHALL send an Echo of the display name of the new Part to the Phone within 300 ms and SHALL keep the current Layout.
9. WHEN the Phone sends an Explode_Factor value, THE Scene SHALL move each Part along its explode direction to the Explode_Factor times 1.0 world unit within 400 ms, using eased animation.
10. WHEN the Phone presses "Reset part", THE Product_Viewer SHALL restore the default Part_Style of the selected Part, and WHEN the Phone presses "Reset view", THE Product_Viewer SHALL set the Explode_Factor to 0 and perform the camera reset of Requirement 4 criterion 6.
11. WHEN the Phone presses the previous-part or next-part button, THE Product_Viewer SHALL select the previous or next Part in the order `upper`, `toe_cap`, `heel_counter`, `tongue`, `laces`, `midsole`, `outsole`, wrapping from the last to the first and from the first to the last.
12. FOR ALL Parts and all Part_Metadata, THE inspect Layout SHALL pass the Layout schema, SHALL have at most 16 Components and SHALL contain no overlapping Component rectangles (invariant).
13. FOR ALL Explode_Factor values from 0 to 1, THE Scene SHALL return each Part to its assembled position when the Explode_Factor is set back to 0 (round-trip property).

### Requirement 12: Bidirectional synchronization

**User Story:** As a user, I want the desktop and the phone to agree on what is selected and what each value is, so that I can switch devices without confusion.

#### Acceptance Criteria

1. WHEN the User changes a Part_Style, the Lighting_Preset, the Light_Intensity or the Light_Angle on the desktop while a Phone is connected, THE Phone_Link SHALL send an Echo of the new value to the Phone within 300 ms.
2. WHEN the Phone changes a Part_Style, the Lighting_Preset, the Light_Intensity or the Light_Angle, THE Phone_Link SHALL send an Echo of the value that the Product_State holds after the change, within 300 ms.
3. WHEN the Echo is for a color change, THE Phone_Link SHALL send a visual `pulse` effect that uses the hex value of the Color_Swatch as its color and a duration of 400 ms, and SHALL send a visual `text` effect that shows the display name of the Part and the name of the Color_Swatch.
4. THE Phone_Link SHALL send at most one Echo for the same kind of value in any window of 250 ms, and SHALL send the latest value of the window when the window ends.
5. THE Phone_Link SHALL limit each visual `text` Echo to 64 characters and each Echo duration to between 50 and 5000 ms.
6. WHEN the Phone selects a Part or the User selects a Part on the desktop, THE Phone_Link SHALL send the selection to the Phone as described in Requirement 11 criteria 1, 6 and 8 and SHALL accept the selection from the Phone as described in Requirement 5 criterion 8, so that both devices show the same selected Part.
7. IF a Feedback_Message cannot be sent, THEN THE Phone_Link SHALL discard that message, keep the Product_State unchanged and send the next Feedback_Message normally.
8. WHEN a Phone joins or reconnects, THE Phone_Link SHALL send the Layout of the current Viewer_Mode and an Echo of the selected Part, if any, within 500 ms of the join.
9. WHILE the Phone is connected, THE Product_Viewer SHALL treat the Product_State as authoritative, so that every desktop control, the Scene and the Echo sent to the Phone all show the same value.

### Requirement 13: Sensor permission and touch fallback

**User Story:** As a user, I want clear help when motion access is missing or denied, so that I can still rotate the sneaker with touch.

#### Acceptance Criteria

1. WHILE a Phone is connected and no Motion_Sample has arrived, THE Product_Viewer SHALL show on the desktop a notice that states two things: iPhone users must tap "Enable motion" on the Phone, and motion access needs the page to be served over HTTPS.
2. WHEN the first Motion_Sample arrives, THE Product_Viewer SHALL remove the notice and show "Motion active" on the desktop within 500 ms.
3. WHILE the Viewer_Mode is `explore`, a Phone is connected and no Motion_Sample has arrived for 5 seconds, THE Phone_Link SHALL send the Touch_Fallback Layout to the Phone, and THE Touch_Fallback Layout SHALL add one product-rotation joystick to the `explore` Layout.
4. WHILE the product-rotation joystick is held away from its center, THE Scene SHALL rotate the Sneaker_Model at up to 90 degrees per second at full deflection multiplied by the motion sensitivity, in proportion to the deflection.
5. WHEN a Motion_Sample arrives while the Touch_Fallback Layout is shown, THE Phone_Link SHALL send the standard `explore` Layout within 500 ms and reset the held state of the product-rotation joystick.
6. WHEN the Phone page becomes hidden and Motion_Samples stop for 5 seconds while the Viewer_Mode is `explore`, THE Phone_Link SHALL treat the situation as no Motion_Sample (criterion 3), and WHEN the Phone page becomes visible and Motion_Samples resume, THE Phone_Link SHALL apply criterion 5.
7. WHILE the Viewer_Mode is `customize` or `inspect`, THE Phone_Link SHALL ignore Motion_Samples for the product rotation, and WHEN the Viewer_Mode returns to `explore`, THE Phone_Link SHALL use the neutral orientation set by the last "Center" press.
8. THE Product_Viewer SHALL show the motion state on the desktop as one of "Waiting for motion", "Motion active" or "Touch fallback".

### Requirement 14: Input validation and rate control

**User Story:** As a user, I want the app to ignore malformed or hostile input, so that a faulty phone or a forged message cannot break my session.

#### Acceptance Criteria

1. THE Phone_Link SHALL parse the payload of every input from the Phone with Zod before it changes the Product_State.
2. IF a numeric payload value is not a finite number, THEN THE Phone_Link SHALL treat that value as 0 for joystick and Motion_Sample axes and SHALL discard the input for slider values.
3. IF a joystick value lies outside -1 to 1, THEN THE Phone_Link SHALL limit it to -1 to 1.
4. IF a slider value lies outside the range of that slider, THEN THE Phone_Link SHALL limit it to the range, and WHERE the slider has a step, THE Phone_Link SHALL round it to the nearest step.
5. IF a keypad input names a key id that is not defined in the active Layout, THEN THE Phone_Link SHALL discard the input without changing the Product_State.
6. IF an input comes from a device other than the connected Phone, THEN THE Phone_Link SHALL discard the input without changing the Product_State.
7. IF the gap between two Motion_Samples exceeds 0.15 seconds, THEN THE Phone_Link SHALL use 0.15 seconds as the time covered by the later sample.
8. WHEN several inputs with the same Input_Name arrive in one rendered frame, THE Product_Viewer SHALL apply the latest value for continuous inputs (joystick, slider, Motion_Sample) and SHALL apply every discrete input (button and keypad) once, in arrival order.
9. THE Phone_Link SHALL send at most 4 Feedback_Messages per second per kind of Echo and at most 1 haptic message per 100 ms.
10. FOR ALL payloads, parsed or discarded, THE Product_Viewer SHALL keep the Product_State valid, so that every Part_Style, Light_Intensity, Light_Angle, Zoom_Value and Explode_Factor stays inside its allowed range (invariant).

### Requirement 15: Disconnect and reconnect

**User Story:** As a user, I want the sneaker design to survive a dropped phone connection, so that I can reconnect and continue.

#### Acceptance Criteria

1. WHEN the connected Phone disconnects, THE Pairing_Panel SHALL set the Connection_State to `waiting`, show the text "Phone disconnected" and show a new QR code within 2000 ms.
2. WHEN the connected Phone disconnects, THE Product_Viewer SHALL keep the Product_State, the Camera and the Scene unchanged and SHALL stop all rotation and orbit motion that a held phone control was producing.
3. WHEN a Phone connects after a disconnect, THE Phone_Link SHALL apply Requirement 12 criterion 8, and THE Viewer_Mode SHALL be the Viewer_Mode that was active before the disconnect.
4. WHILE no Phone is connected, THE Product_Viewer SHALL keep every desktop control and every pointer interaction fully working.
5. IF the relay connection is lost, THEN THE Connection_State SHALL be `reconnecting` while the Host_SDK retries, and WHEN the Host_SDK reports that the connection cannot be restored, THE Connection_State SHALL be `error` as described in Requirement 1 criterion 6.

### Requirement 16: Brief usage tips

**User Story:** As a first-time user, I want short tips on the desktop and on the phone, so that I know how to use each mode without reading documentation.

#### Acceptance Criteria

1. WHEN the Product_Viewer page opens and the stored tip setting is not "dismissed", THE Product_Viewer SHALL show a desktop tips card with at most 3 Tips visible at the same time, each Tip having at most 90 characters.
2. THE desktop tips card SHALL contain at least one Tip for each of these topics: scan the QR code, drag to orbit, click a part to select it, and the three phone modes.
3. WHEN the User activates "Got it" on the desktop tips card, THE Product_Viewer SHALL hide the card and store the tip setting "dismissed" in the Saved_Configuration.
4. WHEN the User activates "Show tips" on the desktop interface, THE Product_Viewer SHALL show the tips card again.
5. WHEN the Viewer_Mode changes to a mode for the first time since the Phone connected and tips are enabled, THE Phone_Link SHALL send one Tip for that mode to the Phone as a visual `text` effect of at most 64 characters with a duration of 4000 ms.
6. THE Phone_Link SHALL send each phone Tip at most once per mode per connection.
7. WHERE the User has turned tips off on the desktop, THE Phone_Link SHALL send no phone Tip, and THE Product_Viewer SHALL not show the desktop tips card on page open.
8. WHEN the Phone connects, THE Phone_Link SHALL send one Tip about the Mode_Switcher as a visual `text` effect of at most 64 characters, and WHILE the Phone is connected and no Motion_Sample has arrived, THE Phone_Link SHALL replace the desktop tips card with the notice of Requirement 13 criterion 1.
9. THE Product_Viewer SHALL show every desktop Tip and every phone Tip in plain text with no more than 90 characters on the desktop and 64 characters on the Phone.

### Requirement 17: Accessibility and desktop interface quality

**User Story:** As a user, I want a clean, professional interface that I can use with a keyboard and that respects my motion settings, so that the app is comfortable for everyone.

#### Acceptance Criteria

1. THE Product_Viewer SHALL be operable with the keyboard alone for every desktop control, the Part list, the mode selection, the "Phone" button and the tips card, with a visible focus indicator on the focused control.
2. THE Product_Viewer SHALL give every desktop control an accessible name and SHALL expose the selected Part, the current Viewer_Mode and the Connection_State to assistive technology as text.
3. THE Product_Viewer SHALL show text and control labels with a contrast ratio of at least 4.5 to 1 against their background.
4. WHERE the User has enabled reduced motion in the operating system, THE Product_Viewer SHALL turn off interface animation and SHALL apply the behavior of Requirement 4 criterion 9.
5. THE Product_Viewer SHALL keep the desktop panels from covering the center of the Scene at window widths of 1024 pixels and above.
6. WHEN the window width is below 1024 pixels, THE Product_Viewer SHALL collapse the panels into a single scrollable drawer that can be opened and closed with a button.

### Requirement 18: Independence, boundaries and dependencies

**User Story:** As a maintainer, I want the new app to stay separate from the framework and from the other demo, so that the framework stays free of product logic.

#### Acceptance Criteria

1. THE Product_Viewer SHALL live in `apps/midnight-wrap` with the package name `@motionflow/app-midnight-wrap` and SHALL import nothing from `apps/haunted-survival`, from `controller`, from `demo` or from any other workspace's `src` directory.
2. THE Product_Viewer SHALL import MotionFlow symbols only from `@motionflow/core` and `@motionflow/core/qr`.
3. THE implementation SHALL make no change to `packages/core`, `packages/protocol`, `services/relay` or `controller` to support the Product_Viewer.
4. THE Product_Viewer SHALL keep all product, sneaker and configurator terms inside `apps/midnight-wrap`.
5. THE Product_Viewer SHALL declare only dependencies that already appear in the repository at the same versions: `@motionflow/core` (`workspace:*`), `react` 18.3.1, `react-dom` 18.3.1, `three` 0.170.0, `@react-three/fiber` 8.17.10, `zod` 3.23.8, and the dev dependencies `@types/three` 0.170.0 and `vite` 5.4.11.
6. THE Product_Viewer SHALL use the orbit controls and the environment map generator that ship inside the `three` package, and SHALL add no `@react-three/drei` dependency and no other new dependency.
7. THE Product_Viewer SHALL extend `tsconfig.base.json` with TypeScript strict mode and SHALL parse all stored and received data with Zod.
8. THE Product_Viewer SHALL expose no deep-import path, and its `package.json` SHALL have an empty `exports` map.
9. WHEN `pnpm lint`, `pnpm typecheck` and `pnpm test` run after the app is added, THE Boundary_Lint, the type checks and the tests SHALL exit with status 0.
10. THE Product_Viewer SHALL connect to the same relay and the same Controller_App as `apps/haunted-survival`, and SHALL serve its dev page on the port given by `DEMO_PORT`.

### Requirement 19: Testability of the pure logic

**User Story:** As a maintainer, I want the product rules to be testable without a browser or a phone, so that the behavior stays correct as the app grows.

#### Acceptance Criteria

1. THE Product_Viewer SHALL keep the Product_State transitions, the Part_Metadata, the Layout builders, the input parsers, the Echo planner, the Config_Parser and the Config_Printer in modules that use no DOM, no three.js and no timers, and that take the clock and any random source as inputs.
2. THE Product_Viewer SHALL include property-based tests with `fast-check` that cover the round-trip of Requirement 7 criterion 9, the invariants of Requirement 7 criterion 10, Requirement 9 criterion 11, Requirement 11 criteria 12 and 13, and Requirement 14 criterion 10.
3. THE Product_Viewer SHALL include a test that builds the Layout of every Viewer_Mode and every inspect Layout and asserts the Layout schema, the Component count, the geometry rules and the label length limits.
4. THE Product_Viewer SHALL include a test that sends malformed, out-of-range and foreign-device inputs to the Phone_Link and asserts that the Product_State stays valid.
5. THE Product_Viewer SHALL include a test with a fake Host_SDK that asserts a Viewer_Mode switch calls `setMode` or `setLayout` without creating a new session.

## Open Questions and Dependency Decisions

1. **Dependencies (decision recorded).** `coding-standards` lists `react`, `react-dom`, `vite`, `zod`, `ws`, `vitest`, `fast-check` and `qrcode` as allowed. It does not list `three` or `@react-three/fiber`. The repository already uses both, at `three` 0.170.0 and `@react-three/fiber` 8.17.10, in `apps/haunted-survival`, and the existing zombie spec accepted them. This spec reuses those exact versions. `@react-three/drei` is not used anywhere in the repository and is not on the allowed list. Requirement 18 criterion 6 therefore uses `OrbitControls` and `RoomEnvironment` from `three/examples/jsm`, and builds the hover highlight, the contact shadow and the camera animation in app code. Please confirm this, or approve `@react-three/drei` as an explicit exception.
2. **Phone color swatches.** The public Layout has no swatch Component, so swatches are keypad keys with text labels of at most 8 characters, and the Echo `pulse` shows the chosen color. A real colored swatch needs a new generic Component in `packages/protocol` and `controller`. That change is out of scope here because the request says not to modify the framework. Do you want to accept text swatches, or open a separate spec for a generic `swatch` Component?
3. **Pinch zoom on the phone.** The Controller_App has no pinch gesture and the Layout has no pinch Component, so the phone zooms with a slider. A generic pinch input would also be a framework change. Confirm that the slider satisfies "pinch or slider".
4. **Showing current values on the phone.** A Layout cannot set a slider's initial position or show a value. After a desktop change, the phone slider may show an older position, and the Echo text shows the true value. The design must decide how to reduce this, for example by resending the Layout when the Viewer_Mode or the selected Part changes. Please confirm that the Echo approach is acceptable.
5. **Per-part Layouts: `setLayout` or registered modes.** The Inspect mode needs a different Layout for each Part. The design must choose between registering one mode per Part (for example `inspect.upper`) and calling `setLayout`. `setLayout` sets the active mode to `null`, and the host discards inputs whose mode tag differs from the active mode. The design must verify how inputs sent after `setLayout` are tagged, before it picks `setLayout`. The Product_Viewer tracks its own Viewer_Mode in either case, so these two options do not change the requirements.
6. **Auto-switching to Inspect.** The request says the phone should "automatically display relevant controls" when a desktop part is selected. This spec does that only while the phone is in Inspect mode, and it never changes the mode without a user action. If you want a desktop selection to switch the phone to Inspect from any mode, Requirement 11 criterion 8 changes.
7. **Dev port and running next to Haunted Survival.** `apps/haunted-survival` uses `DEMO_PORT` (5174) because the relay allows only the controller and demo origins by default. The Product_Viewer does the same, so it cannot run at the same time as `demo` or `apps/haunted-survival`. A dedicated port would need a change to `scripts/lib/env.mjs` or to `ALLOWED_ORIGINS`. Confirm that sharing the port is acceptable.
8. **Authored sneaker model.** The sneaker is built from code geometry for zero asset weight and no loader. If you have a glTF model with named meshes for the seven Parts, the design can load it with `GLTFLoader` from `three/examples/jsm`, which adds no dependency. Requirement 3 criterion 2 would then change.
9. **Lockfile.** Adding a workspace changes `pnpm-lock.yaml`. The implementation must run `pnpm install` once, and that is the only expected change outside `apps/midnight-wrap` and `.kiro/specs`.
