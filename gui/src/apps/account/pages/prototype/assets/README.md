# Sign-in button assets

These assets are used only by the account Demo.

- `google-sign-in-logo.svg`: logo and gradients from Google's [approved sign-in asset bundle](https://developers.google.com/static/identity/images/signin-assets.zip), `Android + Web/SVG/Light/Theme=Light, Show text=No, Shape=Square, Platform=Android+Web.svg`. The two outer button background/border paths were removed because the Demo renders its own button boundary. The logo drawing and 40 × 40 canvas are preserved.
- `apple-sign-in-logo.svg`: the medium, black logo from [Apple's official web SDK](https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js), preserving its path and 31 × 44 canvas including its built-in padding. The full image is rendered at the button's height, with its visible logo aligned to the other provider icons. The label is HTML text. See `Apple-SignIn-LICENSE.txt` for Apple's accompanying notice.

References: [Google branding guidelines](https://developers.google.com/identity/branding-guidelines), [Sign in with Apple HIG](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple/).

All providers reuse the project's white button styles, including its border, typography, and interaction states. Provider-specific handling is limited to the official logo artwork and its proportions.

Using these assets does not resolve the equal-prominence concern when a provider is placed behind “More sign-in methods”. The two-page layout is a Demo for design review.
