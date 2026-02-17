Let's now move to the website implementation. I want a react implementation for the controller flow. It should have basically the following pages:  
1: Party creation page. Just have a button to create a party and then navigate to nickname input page.
1b: Party join page. It is a placeholder page to recevive shared link for joining party.
2: Nickname input page, If coming in from party creation page, tap "Create Party" will call RPC to create a party. If coming in from party join page, tap "Join Party" will call RPC to join the party.
3: Page to setup player, user has two options: 1 scan button, tap to scan the QR code of the player, extract session ID from QR code then call LinkPlaybackSession RPC to link the session. 2: input seed phrase, tap to call LinkPlaybackSession RPC to link the session.
4: Controller page with start/pause/forward/back/personal offset editor(+/- 0.1 +/- 0.5 +/- 1). We also allow to relink with new playback session and leave party with menu button. Also a info section about current playback session state, party members.

The UI should be simple and clean. It mainly serves mobile browser so layout should fit better with portrait orientation.
