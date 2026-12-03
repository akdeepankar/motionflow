# Requirements Document

## Introduction

Phase 1 of MotionFlow offers one input style: a Fire button. This feature lets a developer compose a phone controller from several reusable components and lets the desktop page change that controller at run time. It covers roadmap Phases 2 to 4:

- A layout-driven Controller_App that renders a Layout of components: Button, Joystick, Slider, Keypad and Radar.
- Motion input from the iPhone Safari DeviceMotion and DeviceOrientation sensors, including the iOS permission flow.
- Adaptive modes: the host registers named modes with `registerMode` and switches among them with `setMode`.
- Host-to-controller feedback: haptics, visuals and audio.

The target device is iPhone Safari. Motion permission requires a user gesture and a secure context (HTTPS). Existing rules still apply: the relay forwards `input.event` by name without interpreting it, all data from a trust boundary is parsed with Zod, apps use only public package exports, the relay core stays pure, secrets are never logged, and `packages/core`, `packages/protocol` and `services/relay` contain no game or theme terms.

## Glossary

- **MotionFlow**: The framework in this repository.
- **Host_SDK**: The desktop-side API in `@motionflow/core` (`createMotion`, `motion`).
- **Controller_Client**: The phone-side client in `@motionflow/core/controller`.
- **Controller_App**: The React and Vite phone web app in `controller`.
- **Controller_UI**: The package `packages/controller-ui` that renders a Layout.
- **Sensors_Package**: The package `packages/sensors` that samples motion sensors.
- **Relay**: The WebSocket relay in `services/relay`.
- **Protocol**: The package `@motionflow/protocol` with Zod schemas, `encode` and `decode`.
- **Component**: One controller element: Button, Joystick, Slider, Keypad, Radar or Motion_Source.
- **Button**: A Component with a pressed and a released state.
- **Joystick**: A two-axis Component whose output is a vector with x and y each in the range -1 to 1.
- **Slider**: A one-axis Component whose output is a number between a configured minimum and maximum.
- **Keypad**: A Component with a configured set of keys. Each key has a label and a key id.
- **Radar**: A Component that shows points sent by the host in a circular view centered on the phone user.
- **Motion_Source**: A non-visual Component that emits gyroscope or tilt values from the phone sensors.
- **Layout**: A declarative description of an ordered list of Components, with the id, type, position, size and options of each Component.
- **Layout_Schema**: The Zod schema that defines a valid Layout.
- **Mode**: A named Layout registered by the host, optionally with a Motion_Source configuration.
- **Active_Mode**: The Mode that a Controller_App currently shows and whose inputs it sends.
- **Component_Id**: A unique string within a Layout that identifies one Component.
- **Input_Engine**: The part of the Controller_Client that normalizes Component output into `input.event` messages and limits their rate.
- **Feedback_Message**: A message from the host to a controller device that requests a haptic, visual or audio effect, or updates a Radar.
- **Feedback_Renderer**: The part of the Controller_App that plays Feedback_Messages.
- **Motion_Permission**: The iOS Safari permission required by `DeviceMotionEvent.requestPermission` and `DeviceOrientationEvent.requestPermission`.
- **Send_Rate_Cap**: The maximum number of `input.event` messages per second that one Controller_Client sends. The value is 40.
- **Relay_Rate_Limit**: The existing limit of 60 messages per second per connection (`rateLimitPerSecond`).
- **Controller_Device**: One phone connected to a session, identified by `deviceId`.
- **Input_Name**: The dotted lowercase name of an `input.event`, as defined by `InputNameSchema`.

## Requirements

### Requirement 1: Layout Description and Validation

**User Story:** As a developer, I want to describe a controller as a Layout of components, so that I can choose and compose controllers for my application.

#### Acceptance Criteria

1. THE Protocol SHALL export the Layout_Schema, which accepts a Layout containing 1 to 16 Components and rejects a Layout containing 0 or more than 16 Components.
2. THE Layout_Schema SHALL accept only the Component types `button`, `joystick`, `slider`, `keypad`, `radar` and `motion`, and SHALL reject any other type value.
3. THE Layout_Schema SHALL require each Component_Id to be a string of 1 to 64 characters that is unique within the Layout, and SHALL reject a Layout in which two Components share a Component_Id.
4. THE Layout_Schema SHALL require each visual Component (`button`, `joystick`, `slider`, `keypad` and `radar`) to have a position (x, y) and a size (width, height). Each value SHALL be a number from 0 to 1 inclusive, as a fraction of the controller screen. The Layout_Schema SHALL also require x + width ≤ 1 and y + height ≤ 1, and width and height SHALL each be greater than 0.
5. THE Layout_Schema SHALL apply the Slider constraints of Requirement 5 and the Keypad constraints of Requirement 6 to the matching Components.
6. THE Layout_Schema SHALL reject a Layout whose UTF-8 JSON encoding exceeds 16384 bytes.
7. WHEN a developer passes a Layout to the Host_SDK, THE Host_SDK SHALL validate it against the Layout_Schema before sending any message to the Relay.
8. IF a Layout fails validation against the Layout_Schema, THEN THE Host_SDK SHALL reject the Layout with a MotionError that names the path of the first failing field, SHALL send no message to the Relay, and SHALL leave the previously accepted Layout and Active_Mode unchanged.
9. THE Protocol SHALL export an encode function that converts a valid Layout to a JSON string and a decode function that converts a JSON string to a Layout. IF the input to the decode function is not valid JSON or fails the Layout_Schema, THEN the decode function SHALL return a validation failure that names the failing path instead of a Layout.
10. FOR ALL valid Layouts, decoding the encoded Layout SHALL produce a Layout equal to the original (round-trip property).

### Requirement 2: Layout Delivery to Controllers

**User Story:** As a developer, I want the phone to show the controller I defined, so that each application gets the controls it needs.

#### Acceptance Criteria

1. WHEN a developer calls `motion.setLayout` with a Layout that passes the Layout_Schema, THE Host_SDK SHALL send the Layout to every Controller_Device connected to the session at the time of the call.
2. IF a developer calls `motion.setLayout` with a Layout that fails the Layout_Schema, THEN THE Host_SDK SHALL reject the call with an error that identifies the failing field, send nothing to any Controller_Device, and keep the previously set Layout unchanged.
3. WHEN a Controller_Device joins a session that has a Layout, THE Host_SDK SHALL send the current Layout to that Controller_Device within 500 ms of the Relay delivering `device.connected` to the host.
4. WHEN the Controller_App receives a Layout message, THE Controller_App SHALL parse the Layout with the Layout_Schema before rendering any Component.
5. WHEN the Controller_App receives a Layout that passes the Layout_Schema, THE Controller_UI SHALL replace the displayed Components with the Components of the new Layout within 200 ms. THE Controller_UI SHALL render each Component at its configured position and size, in the Layout's list order.
6. IF the Controller_App receives a Layout that fails the Layout_Schema, THEN THE Controller_App SHALL keep displaying the previous Layout, SHALL send one error message to the host that identifies the failing field and states that the Layout was rejected, and SHALL NOT render any Component from the rejected Layout.
7. WHERE the host has set no Layout, THE Controller_App SHALL render the Phase 1 Fire button, and pressing it SHALL send an `input.event` named `button.fire`.
8. WHEN the Relay receives a Layout message from the host of a session, THE Relay SHALL forward it to every Controller_Device registered in that same session and to no Controller_Device or host of any other session.
9. IF the Relay receives a Layout message from a connection that is not the host of the session, THEN THE Relay SHALL discard the message, SHALL forward it to no connection, and SHALL send an error message to the sender.

### Requirement 3: Button Component

**User Story:** As a developer, I want a configurable button, so that I can trigger discrete actions from the phone.

#### Acceptance Criteria

1. WHEN a user presses a Button, THE Input_Engine SHALL send one `input.event` named `<Component_Id>.down`, where `<Component_Id>` is the Component_Id of the Button and is a valid Input_Name prefix, within 50 ms of the touch start.
2. WHEN a user releases a Button that was pressed, THE Input_Engine SHALL send one `input.event` named `<Component_Id>.up` within 50 ms of the touch end.
3. WHERE a Button is configured as the Fire button with the name `button.fire`, THE Input_Engine SHALL send one `input.event` named `button.fire` on press and SHALL NOT send `button.fire.down` or `button.fire.up` for that Button.
4. WHILE a Button is held, THE Controller_UI SHALL show the Button in a pressed style that differs visibly from its released style, and THE Controller_UI SHALL show the released style within 50 ms of the release.
5. IF a touch on a Button is cancelled or moves outside the Button bounds while the Button is held, THEN THE Input_Engine SHALL treat it as a release, send one `<Component_Id>.up` event, and THE Controller_UI SHALL show the released style.
6. IF a Button is configured with a Component_Id that does not form a valid Input_Name, THEN THE Layout_Schema SHALL reject the Layout, THE Controller_UI SHALL NOT render the Button, and the validation error SHALL identify the Component_Id.

### Requirement 4: Joystick Component (Continuous Input)

**User Story:** As a developer, I want a joystick, so that I can receive continuous two-axis input from the phone.

#### Acceptance Criteria

1. WHILE a user drags a Joystick, THE Input_Engine SHALL send `input.event` messages whose payload contains x and y values, each between -1 and 1 inclusive.
2. WHEN the touch point moves beyond the Joystick radius, THE Joystick SHALL clamp the vector length to 1 and keep the direction of the touch point, with a direction error of at most 0.001 radians.
3. WHILE the vector length is less than the configured dead zone, THE Joystick SHALL output x equal to 0 and y equal to 0. The dead zone SHALL be a number from 0 to 0.9 inclusive, with a default of 0.1.
4. IF the Layout configures a Joystick dead zone outside the range 0 to 0.9 or a non-numeric dead zone, THEN THE Layout_Schema SHALL reject the Layout, and THE Controller_App SHALL not render the Joystick.
5. WHEN the user lifts the finger from a Joystick or the touch is cancelled by the browser, THE Input_Engine SHALL send one `input.event` with x equal to 0 and y equal to 0 within 50 milliseconds, and no further Joystick `input.event` messages SHALL be sent until the next touch begins.
6. WHILE a user drags a Joystick and the touch point changes, THE Input_Engine SHALL send at least 20 `input.event` messages per second for that Joystick, and no more than the Send_Rate_Cap of 40 `input.event` messages per second across all Components of that Controller_Client.
7. WHILE a user drags a Joystick and the touch point does not change, THE Input_Engine SHALL send no Joystick `input.event` messages.
8. FOR ALL touch points, THE Joystick SHALL output a vector whose length is at most 1 (invariant).
9. WHEN the Relay receives a valid Joystick `input.event` from a registered Controller_Device, THE Relay SHALL forward it unchanged to the host of that session within the Relay_Rate_Limit.
10. WHEN the Host_SDK receives a Joystick `input.event`, THE Host_SDK SHALL invoke, in registration order, every handler registered with `motion.on` for the Input_Name of that Joystick, passing the x and y values.
11. IF an `input.event` for a Joystick has an x or y value that is missing, not a finite number, or outside -1 to 1, THEN THE Host_SDK SHALL discard it, SHALL not invoke any handler, and SHALL keep the session connected.

### Requirement 5: Slider Component

**User Story:** As a developer, I want a slider, so that I can read a bounded single value from the phone.

#### Acceptance Criteria

1. WHEN a user moves a Slider, THE Input_Engine SHALL send an `input.event` whose payload contains a finite number greater than or equal to the configured minimum and less than or equal to the configured maximum, and whose Input_Name is derived from the Component_Id of that Slider.
2. WHERE a Slider has a configured step, THE Slider SHALL output only values equal to the configured minimum plus an integer multiple of the step, rounded to the nearest such value, with ties rounded up, and no greater than the configured maximum.
3. IF a Slider is configured with a minimum that is greater than or equal to the maximum, THEN THE Layout_Schema SHALL reject the Layout and report an error that identifies the Component_Id of the Slider.
4. IF a Slider is configured with a step that is zero, negative, or greater than the difference between the maximum and the minimum, THEN THE Layout_Schema SHALL reject the Layout and report an error that identifies the Component_Id of the Slider.
5. IF a Slider is configured with a minimum or maximum that is not a finite number, THEN THE Layout_Schema SHALL reject the Layout and report an error that identifies the Component_Id of the Slider.
6. WHEN a user releases a Slider, THE Input_Engine SHALL send exactly one final `input.event` containing the last value output by that Slider, regardless of the Send_Rate_Cap.
7. FOR ALL Slider positions, THE Slider SHALL output a value within the configured minimum and maximum inclusive, and, WHERE a step is configured, a value that satisfies criterion 2 (invariant).

### Requirement 6: Keypad Component

**User Story:** As a developer, I want a keypad, so that I can collect discrete key presses such as numbers or commands.

#### Acceptance Criteria

1. THE Layout_Schema SHALL accept a Keypad that has 1 to 20 keys, where each key has a key id of 1 to 32 characters that is unique within that Keypad, and a label of 1 to 8 characters.
2. IF a Keypad configuration has 0 keys, more than 20 keys, a key id that is empty or longer than 32 characters, or a label that is empty or longer than 8 characters, THEN THE Layout_Schema SHALL reject the Layout and report which Component_Id and which key failed validation.
3. IF a Keypad configuration contains duplicate key ids, THEN THE Layout_Schema SHALL reject the Layout and report the Component_Id of the Keypad and the duplicated key id.
4. WHEN a user presses a key on a Keypad, THE Input_Engine SHALL send one `input.event` whose payload contains the Component_Id of the Keypad and the key id of the pressed key.
5. WHEN a user presses a key on a Keypad, THE Controller_UI SHALL show that key in the pressed style within 100 ms, and SHALL return it to the default style within 100 ms of the release.
6. WHEN the Controller_Client has sent 40 `input.event` messages within the last 1,000 ms and a user presses a key, THE Input_Engine SHALL still send that key press without dropping it, and SHALL delay it until the Send_Rate_Cap allows sending.

### Requirement 7: Radar Component

**User Story:** As a developer, I want a radar display on the phone, so that I can show nearby points from the desktop application.

#### Acceptance Criteria

1. WHEN the Controller_App receives a valid radar Feedback_Message for a Component_Id in the Active_Mode, THE Controller_UI SHALL draw each point on the Radar at its angle and distance within 100 ms of receipt, with angle 0 at the top of the Radar, angles increasing clockwise, distance 0 at the center and distance 1 at the outer edge.
2. THE Protocol SHALL define a radar point as an angle in degrees from 0 up to but not including 360, a distance from 0 to 1 inclusive, and an optional label of 1 to 16 characters.
3. THE Protocol SHALL accept a radar update with 0 to 64 points and SHALL reject a radar update with more than 64 points.
4. WHEN the Controller_App receives a valid radar update, THE Controller_UI SHALL replace all points of the previous update for that Radar, so that the Radar shows only the points of the latest update.
5. WHEN the Controller_App receives a valid radar update with 0 points, THE Controller_UI SHALL remove all points from that Radar.
6. IF a radar update has a point with a distance outside the range 0 to 1, an angle outside the range 0 up to but not including 360, a label longer than 16 characters, or a non-finite number, THEN THE Controller_App SHALL reject the whole update, keep the points of the previous update on the Radar, and draw none of the points of the rejected update.
7. IF the Controller_App receives a radar update with more than 64 points, THEN THE Controller_App SHALL reject the whole update and keep the points of the previous update on the Radar.
8. IF the Controller_App receives a radar update for a Component_Id that is not in the Active_Mode, THEN THE Controller_App SHALL discard the update and leave every displayed Radar unchanged.

### Requirement 8: Motion Permission Flow on iPhone

**User Story:** As a phone user, I want to grant motion access with one clear tap, so that tilt and gyroscope controls work on my iPhone.

#### Acceptance Criteria

1. WHILE the Active_Mode contains a Motion_Source and Motion_Permission has not been granted, THE Controller_App SHALL show one enable-motion button and SHALL NOT start sensor sampling.
2. WHEN the user taps the enable-motion button, THE Sensors_Package SHALL call the Motion_Permission request for DeviceMotionEvent and DeviceOrientationEvent synchronously within that tap's event handler, before any asynchronous wait.
3. WHEN Motion_Permission is granted, THE Sensors_Package SHALL start sampling the sensors configured for the Motion_Source within 500 ms and THE Controller_App SHALL hide the enable-motion button.
4. IF the user denies Motion_Permission, THEN THE Controller_App SHALL show a message stating that motion access was denied and giving the Safari settings steps to re-enable it, SHALL NOT start sensor sampling, SHALL NOT call the Motion_Permission request again until the user taps the enable-motion button again, and SHALL keep every non-motion Component usable.
5. IF the page is not in a secure context, THEN THE Controller_App SHALL show a message stating that motion requires HTTPS, SHALL NOT call the Motion_Permission request, and SHALL keep every non-motion Component usable.
6. IF the browser lacks DeviceMotionEvent or DeviceOrientationEvent, THEN THE Controller_App SHALL show a message stating that motion sensors are unsupported, SHALL NOT show the enable-motion button, and SHALL keep every non-motion Component usable.
7. IF the Motion_Permission request is called without a user gesture, THEN THE Sensors_Package SHALL NOT forward that call to the browser and SHALL leave Motion_Permission ungranted. The Sensors_Package SHALL NOT call the Motion_Permission request at page load, on reconnect, or on Mode change.
8. WHEN the Controller_App reloads the page and reconnects to the session, THE Controller_App SHALL check the current Motion_Permission state without calling the Motion_Permission request, and SHALL show the enable-motion button again if Motion_Permission is not granted.

### Requirement 9: Gyroscope and Tilt Input

**User Story:** As a developer, I want gyroscope and tilt values from the phone, so that I can build motion-based interactions.

#### Acceptance Criteria

1. WHILE sampling is active and the Motion_Source is configured for tilt, THE Input_Engine SHALL send `input.event` messages whose payload contains pitch and roll as finite numbers in degrees, at the configured sampling rate and never above the Send_Rate_Cap.
2. WHILE sampling is active and the Motion_Source is configured for gyroscope, THE Input_Engine SHALL send `input.event` messages whose payload contains rotation rates about the x, y and z axes as finite numbers in degrees per second, at the configured sampling rate and never above the Send_Rate_Cap.
3. THE Sensors_Package SHALL normalize tilt so that pitch is between -90 and 90 degrees inclusive and roll is between -180 and 180 degrees inclusive.
4. THE Sensors_Package SHALL accept a configured sampling rate that is an integer from 1 to 30 samples per second inclusive, and SHALL use 20 samples per second WHERE no rate is configured.
5. IF the configured sampling rate is not an integer from 1 to 30, THEN THE Sensors_Package SHALL reject the configuration with an error that identifies the rate as invalid, and SHALL keep the previous sampling rate, or the default of 20 if none was set.
6. IF a sensor event contains a null, undefined, NaN or infinite value in any field required for the configured Motion_Source type, THEN THE Sensors_Package SHALL drop that whole sample, send no `input.event` for it, and continue sampling.
7. WHEN a user calls the calibrate action of a tilt Motion_Source while sampling is active, THE Sensors_Package SHALL store the most recent valid orientation as the zero reference, and SHALL report each later sample relative to that reference, normalized according to criterion 3.
8. IF the calibrate action is called while no valid orientation sample has been received, THEN THE Sensors_Package SHALL keep the existing zero reference and report a calibration failure to the caller.
9. WHEN the Controller_App page becomes hidden, THE Sensors_Package SHALL stop sampling, and THE Input_Engine SHALL send no further motion `input.event` messages until sampling resumes.
10. WHEN the Controller_App page becomes visible and Motion_Permission is granted, THE Sensors_Package SHALL resume sampling within 500 milliseconds at the configured sampling rate, and SHALL retain the zero reference set before the page was hidden.
11. FOR ALL pairs of raw orientation values that are finite numbers, THE Sensors_Package SHALL produce normalized tilt values within the ranges in criterion 3 (invariant).

### Requirement 10: Input Rate Control

**User Story:** As a developer, I want continuous inputs to stay within the relay limit, so that the relay does not reject controller messages.

#### Acceptance Criteria

1. THE Input_Engine SHALL send at most 40 `input.event` messages (the Send_Rate_Cap) in any sliding window of 1000 milliseconds, counted across all Components of one Controller_Client.
2. WHEN several continuous Components (Joystick, Slider, Motion_Source) produce values within the same sending interval of 25 milliseconds, THE Input_Engine SHALL send only the latest value for each Input_Name produced in that interval and discard the earlier values for that Input_Name.
3. THE Input_Engine SHALL send every discrete event (Button press, Button release, Keypad key press, and the final Joystick or Slider value when the user releases the Component) exactly once, without dropping or merging it, in the order in which the events occurred.
4. WHEN the 40-message cap leaves no capacity in the current 1000 millisecond window, THE Input_Engine SHALL send queued discrete events before any continuous value, and SHALL discard continuous values that have been superseded by a newer value of the same Input_Name.
5. IF the Relay returns a `rate_limited` error, THEN THE Input_Engine SHALL halve the sampling rate of continuous Components for 2000 milliseconds from the time the error is received, and then restore the configured rate.
6. IF the Relay returns another `rate_limited` error while the halved rate is active, THEN THE Input_Engine SHALL restart the 2000 millisecond period from the time of that error and SHALL NOT reduce the rate below one half of the configured rate.
7. THE Input_Engine SHALL set the `timestamp` of each `input.event` to the time the value was captured, in integer epoch milliseconds, and SHALL NOT change it when a message is delayed by rate control.
8. FOR ALL sequences of input values, THE Input_Engine SHALL send no more than 40 messages in any window of 1000 milliseconds (invariant), and SHALL preserve the relative order of discrete events (invariant).

### Requirement 11: Adaptive Modes

**User Story:** As a developer, I want to switch the phone controller between modes, so that one phone adapts to the current stage of my application.

#### Acceptance Criteria

1. WHEN a developer calls `motion.registerMode(name, mode)` with a name of 1 to 64 characters and a Mode that passes the Layout_Schema, THE Host_SDK SHALL store the Mode under the name without changing the Active_Mode or sending any message to a Controller_Device.
2. WHEN a developer calls `registerMode` with a name that is already registered and a Mode that passes the Layout_Schema, THE Host_SDK SHALL replace the stored Mode with the new Mode.
3. IF a developer calls `registerMode` with a Mode that fails the Layout_Schema or with a name that is empty or longer than 64 characters, THEN THE Host_SDK SHALL throw a MotionError and keep the previously stored Mode for that name unchanged.
4. WHEN a developer calls `motion.setMode(name)` with a registered name that differs from the Active_Mode name, THE Host_SDK SHALL set the Active_Mode to that Mode and send the Mode to every Controller_Device connected at the time of the call.
5. IF a developer calls `motion.setMode(name)` with a name that is not registered, THEN THE Host_SDK SHALL throw a MotionError, keep the Active_Mode unchanged and send no message to any Controller_Device.
6. WHEN a developer calls `motion.setMode(name)` with the name of the current Active_Mode, THE Host_SDK SHALL send the Mode to every connected Controller_Device and SHALL NOT emit a `mode.changed` event.
7. WHEN the Controller_App receives a Mode that passes the Layout_Schema, THE Controller_App SHALL replace the rendered Layout with the Layout of the Mode within 100 milliseconds of receipt.
8. IF the Controller_App receives a Mode that fails the Layout_Schema, THEN THE Controller_App SHALL discard the Mode and keep the rendered Layout, the Active_Mode and the held Components unchanged.
9. WHEN the Controller_App changes Active_Mode, THE Controller_App SHALL, before rendering the new Layout, release every held Component and send one release or zero-value `input.event` for each released Component, tagged with the name of the previous Active_Mode.
10. WHEN the Controller_App changes Active_Mode to a Mode that has no Motion_Source, THE Sensors_Package SHALL stop sampling within 100 milliseconds of the change.
11. WHEN the Controller_App changes Active_Mode, THE Controller_App SHALL keep the same session and the same WebSocket connection, and SHALL NOT send a new `session.join`.
12. WHEN a Controller_Device joins or reconnects while an Active_Mode is set, THE Host_SDK SHALL send the Active_Mode to that Controller_Device within 500 milliseconds of the device being registered.
13. WHEN the Active_Mode changes to a different Mode name, THE Host_SDK SHALL invoke every handler registered with `motion.on("mode.changed", ...)` in registration order, passing the new Mode name.
14. THE Input_Engine SHALL tag each `input.event` with the name of the Active_Mode that was active when the Component produced the event.
15. IF the Host_SDK receives an `input.event` tagged with a Mode name that differs from the current Active_Mode name, THEN THE Host_SDK SHALL discard the event without invoking any `motion.on` handler for it.

### Requirement 12: Host-to-Controller Feedback

**User Story:** As a developer, I want the desktop page to send feedback to the phone, so that the controller reacts to what happens in the application.

#### Acceptance Criteria

1. THE Protocol SHALL define a Feedback_Message with a `kind` that is exactly one of `haptic`, `visual`, `audio` or `radar`, an optional target `deviceId`, and a payload that is validated by a Zod schema specific to that `kind`.
2. WHEN a developer calls `motion.feedback` with a valid Feedback_Message and a target `deviceId` of a connected Controller_Device of the session, THE Relay SHALL forward the message to that Controller_Device and to no other connection.
3. WHEN a developer calls `motion.feedback` with a valid Feedback_Message and no target `deviceId`, THE Relay SHALL forward the message to every connected Controller_Device of the session and to no connection outside that session.
4. WHEN a developer calls `motion.feedback` with no target `deviceId` and the session has zero connected Controller_Devices, THE Relay SHALL forward the message to no connection and SHALL NOT return an error to the host.
5. IF a Feedback_Message fails Protocol validation when the host sends it, THEN THE Relay SHALL discard the message, forward it to no Controller_Device, and return an `invalid_message` error to the sender.
6. IF a connection other than the host of a session sends a Feedback_Message, THEN THE Relay SHALL reject the message with an `unauthorized` error, forward it to no Controller_Device, and keep the sender's connection open.
7. IF a Feedback_Message targets a `deviceId` that is not connected to the session, THEN THE Relay SHALL return a `device_mismatch` error to the host and forward the message to no Controller_Device.
8. WHEN the Controller_App receives a message, THE Controller_Client SHALL parse it with the Zod schema for its `kind` before the Feedback_Renderer plays any effect.
9. IF a received Feedback_Message fails validation, THEN THE Controller_Client SHALL discard the message, SHALL NOT invoke the Feedback_Renderer, and SHALL keep the connection open.
10. THE Relay SHALL forward a Feedback_Message payload unchanged, without reading or modifying the effect parameters.
11. WHEN the host sends a Feedback_Message, THE Relay SHALL count the message toward the Relay_Rate_Limit of the host connection, once per message regardless of the number of recipients.

### Requirement 13: Haptic Feedback

**User Story:** As a phone user, I want my phone to vibrate when the application asks, so that I feel what happens on screen.

#### Acceptance Criteria

1. WHEN the Controller_App receives a Feedback_Message of haptic type that passes Protocol validation, THE Feedback_Renderer SHALL start vibrating the phone with the requested pattern within 100 milliseconds of receipt.
2. THE Protocol SHALL accept a haptic pattern only if it contains 1 to 16 segments and each segment is an integer number of milliseconds from 1 to 1000 inclusive.
3. IF a haptic Feedback_Message fails Protocol validation, THEN THE Controller_App SHALL discard the message without vibrating or showing a flash, and SHALL keep the Active_Mode and the connection to the Relay unchanged.
4. IF the browser does not support the Vibration API, THEN THE Feedback_Renderer SHALL show a full-screen visual flash for 150 milliseconds instead of the vibration.
5. WHERE the user has turned off feedback in the Controller_App settings, THE Feedback_Renderer SHALL skip haptic Feedback_Messages, producing neither vibration nor visual flash.
6. WHEN the Controller_App receives a valid haptic Feedback_Message while a previous haptic pattern is still playing, THE Feedback_Renderer SHALL stop the previous pattern and play the new pattern.

### Requirement 14: Visual Feedback

**User Story:** As a phone user, I want the controller to show visual cues, so that I see state changes from the application.

#### Acceptance Criteria

1. WHEN the Controller_App receives a valid visual Feedback_Message that targets a Component_Id in the Active_Mode, THE Feedback_Renderer SHALL apply the requested effect to that Component within 100 milliseconds of receipt.
2. WHEN the Controller_App receives a valid visual Feedback_Message that has no target Component_Id, THE Feedback_Renderer SHALL apply the requested effect to the whole screen within 100 milliseconds of receipt.
3. THE Protocol SHALL accept the visual effects `flash`, `pulse` and `text`, each with a color given as a six-digit hexadecimal value and an integer duration from 50 to 5000 milliseconds inclusive.
4. WHERE a visual effect is of kind `text`, THE Protocol SHALL accept text of 1 to 64 characters inclusive and SHALL reject text that is empty or longer than 64 characters.
5. THE Feedback_Renderer SHALL render the text of a visual Feedback_Message as plain text, so that markup characters in the text appear as literal characters and create no elements.
6. WHEN the duration of a visual effect elapses, THE Feedback_Renderer SHALL restore the appearance that the targeted Component or screen had before the effect started, within 100 milliseconds.
7. IF a visual Feedback_Message targets a Component_Id that is not in the Active_Mode, THEN THE Feedback_Renderer SHALL discard the message, leave the displayed appearance unchanged, and keep the connection open.
8. IF the Controller_App receives a visual Feedback_Message that fails Protocol validation (unknown effect, color that is not six hexadecimal digits, duration outside 50 to 5000 milliseconds, or text longer than 64 characters), THEN THE Feedback_Renderer SHALL discard the message, leave the displayed appearance unchanged, and keep the connection open.

### Requirement 15: Audio Feedback

**User Story:** As a phone user, I want to hear sounds from the controller, so that the application can give audible cues.

#### Acceptance Criteria

1. WHEN the Controller_App receives an audio Feedback_Message that passes Protocol validation, IF audio is unlocked and feedback is turned on in the Controller_App settings, THEN THE Feedback_Renderer SHALL play one tone with the requested frequency, duration and volume, starting within 100 milliseconds of receipt.
2. THE Protocol SHALL define an audio Feedback_Message as a tone with a frequency from 50 to 5000 Hz inclusive, an integer duration from 20 to 2000 milliseconds inclusive, and a volume from 0 to 1 inclusive.
3. IF the Controller_App receives an audio Feedback_Message with a frequency, duration or volume outside the ranges in criterion 2, or with a missing or non-numeric field, THEN THE Controller_App SHALL discard the message without playing a tone and SHALL keep the connection open.
4. WHEN the user first taps the Controller_App after it loads, THE Controller_App SHALL unlock audio playback, because iOS Safari allows audio only after a user gesture.
5. WHILE audio is not unlocked, THE Controller_App SHALL show an enable-audio prompt, and THE Feedback_Renderer SHALL skip audio Feedback_Messages without queuing them for later playback.
6. WHEN audio becomes unlocked, THE Controller_App SHALL remove the enable-audio prompt within 100 milliseconds.
7. WHERE the user has turned off feedback in the Controller_App settings, THE Feedback_Renderer SHALL skip audio Feedback_Messages without queuing them for later playback.
8. IF the Feedback_Renderer is playing a tone when another valid audio Feedback_Message is accepted, THEN THE Feedback_Renderer SHALL stop the current tone and play the new tone, so that at most one tone plays at a time.

### Requirement 16: Public API and Package Boundaries

**User Story:** As a developer, I want a clear public API, so that I can use the new controllers without importing internal code.

#### Acceptance Criteria

1. THE Host_SDK SHALL export the functions `setLayout`, `registerMode`, `setMode` and `feedback` as members of the `Motion` object, and each function SHALL have an exported TypeScript type that `tsc` strict mode accepts in a consumer project.
2. THE Controller_UI SHALL export the Button, Joystick, Slider, Keypad and Radar components and a Layout renderer from the single entry point declared in its `exports` map.
3. THE Sensors_Package SHALL export its sampling API from the single entry point declared in its `exports` map.
4. THE `exports` map of each package under `packages/*` SHALL contain no entry that points to a path other than a documented public entry point.
5. WHEN `pnpm lint` runs and a file under `apps/*` imports from the `src` directory of a package or from a path outside that package's `exports` map, THE boundary lint SHALL exit with a non-zero status and report the file path and the import specifier.
6. WHEN `pnpm lint` runs and a file in `packages/core`, `packages/protocol` or `services/relay` contains the term `haunted`, `ghost`, `horror`, `spooky`, `monster` or `survival` (case-insensitive), THE boundary lint SHALL exit with a non-zero status and report the file path and the term.
7. THE `controller` and `demo` workspaces SHALL import Controller_UI symbols only through the public exports of the packages.
8. WHEN a Controller_Device sends a valid `input.event` whose Input_Name is not used by any other message in the Protocol, THE Relay SHALL forward it to the host of that session unchanged, without any change to Relay code.
9. IF a file under `packages/*` imports from `apps/*`, THEN THE boundary lint SHALL exit with a non-zero status and report the file path and the import specifier.

### Requirement 17: Security and Validation

**User Story:** As a maintainer, I want every new message validated and secrets protected, so that new features do not weaken the system.

#### Acceptance Criteria

1. WHEN the Relay receives a frame of a new message type (Layout, Mode, Feedback_Message or motion input), THE Relay SHALL parse the frame with the Protocol Zod schema for that type before it forwards the frame, changes session state or sends any reply.
2. IF a frame of a new message type fails Protocol schema validation, THEN THE Relay SHALL discard the frame without forwarding it, send the sender an `invalid_message` error, leave session state unchanged, and count the frame toward the existing invalid-frame limit.
3. IF a frame of a new message type is larger than 16384 bytes, THEN THE Relay SHALL discard the frame without forwarding it, send the sender an `invalid_message` error, and count the frame toward the existing invalid-frame limit.
4. THE Protocol SHALL reject any encoded message of a new type whose encoded size exceeds 16384 bytes, and SHALL accept a message whose encoded size is exactly 16384 bytes if it is otherwise valid.
5. THE Relay SHALL emit no log event that contains Layout contents, Feedback_Message payloads or sensor values. Every log event field SHALL be limited to the existing non-secret fields, such as event type, session id and error code.
6. THE Controller_App SHALL render every text value from a Layout (labels, key labels, titles) and from a Feedback_Message as a plain text string, so that a value containing HTML markup such as `<b>x</b>` appears on screen as the literal characters and creates no DOM element.
7. THE Pairing_URL SHALL contain no Layout, Mode or sensor data. Its only data SHALL be the existing session identification and the Pairing_Token in the `#` fragment.
8. THE Relay core SHALL take the clock and random source as injected inputs for the rules of every new message type, SHALL start no timers, and SHALL contain no `node:` imports.

### Requirement 18: Demo Application

**User Story:** As an evaluator, I want a demo page that shows each controller type, so that I can see the new capabilities on my iPhone.

#### Acceptance Criteria

1. THE demo app SHALL register exactly five Modes with `registerMode`: one with a Joystick, one with a Motion_Source for tilt and gyroscope, one with a Slider, one with a Keypad and a Radar, and one with a Button that emits `button.fire`.
2. WHEN a Controller_Device joins the session, THE demo app SHALL set the Fire Button Mode as the Active_Mode within 500 ms of receiving `device.connected`.
3. THE demo app SHALL show the name of the current Active_Mode in a visible indicator on the demo page.
4. WHEN the Active_Mode changes, THE demo app SHALL update the Active_Mode indicator within 500 ms.
5. WHEN the demo app receives an `input.event` from the Controller_Device, THE demo app SHALL update the displayed value for that Input_Name within 100 ms of receipt, showing the latest value received.
6. WHEN the user selects a Mode on the demo page, THE demo app SHALL call `setMode` once with the name of that Mode.
7. IF `setMode` fails or rejects the selected Mode, THEN THE demo app SHALL keep the previous Active_Mode in the indicator and show an error indication on the demo page.
8. WHEN the demo app receives a `button.fire` event, THE demo app SHALL send one haptic Feedback_Message and one visual Feedback_Message to the Controller_Device that sent the event.
9. WHILE the Mode containing the Radar is the Active_Mode, THE demo app SHALL send Radar updates at no more than 10 updates per second.
10. WHEN the Mode containing the Radar stops being the Active_Mode, THE demo app SHALL stop sending Radar updates within 100 ms.
11. THE demo app SHALL import only from the public exports of packages, and `pnpm lint` SHALL report no boundary violations for `demo`.
12. THE demo app SHALL contain no game or theme terms from the scope rule, and `pnpm lint` SHALL report no term violations in `packages/core`, `packages/protocol` and `services/relay`.

### Requirement 19: Backward Compatibility

**User Story:** As an existing user of the Phase 1 API, I want my Fire button flow to keep working, so that upgrading does not break my application.

#### Acceptance Criteria

1. WHEN a page calls `motion.start` and a Controller_Device presses the Fire button, THE Host_SDK SHALL invoke every handler registered with `motion.on("button.fire", ...)` exactly once per press, in registration order, with the same arguments and the same session creation result (session id, expiry and Pairing_URL with the Pairing_Token in the `#` fragment) as in Phase 1.
2. WHERE no Layout and no Mode is set, THE Controller_App SHALL render only the single Fire button and SHALL send `input.event` with Input_Name `button.fire` on each press.
3. THE Protocol SHALL accept every Phase 1 message type (`session.create`, `session.created`, `session.join`, `session.joined`, `device.connected`, `input.event`) and every message that passed Phase 1 schema validation SHALL pass validation unchanged.
4. IF the Relay receives a message whose type is not defined in the Protocol, THEN THE Relay SHALL reject that message with an error response to the sender, SHALL keep the connection open, and SHALL continue to forward valid Phase 1 messages on every other connection and on that same connection.
5. IF a Controller_Client or Host_SDK that does not use the new message types connects to the Relay, THEN THE Relay SHALL complete pairing, forward `button.fire` events to the host of that session, and apply the Relay_Rate_Limit exactly as in Phase 1.
