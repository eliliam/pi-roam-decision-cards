# Decision cards

A [Pi Roam](https://www.npmjs.com/package/@earendil-works/pi-roam) plugin that lets agents ask you for decisions on a
card you can answer at a glance.

<img src="docs/images/demo.gif" alt="An agent asks which of two charts to use on a card. The person picks one and sends it, and the agent goes on.">

- **Everything in one place:** related questions, their context, and the pros and cons of each option.
- **Answer your way:** pick an option, write your own, add a note or decline.
- **No waiting around:** the agent keeps working on what doesn't depend on your answer.

## See what you decide

<table>
<tr>
<td width="50%"><b>Before and after</b><br><img src="docs/images/before-after.gif" alt="A question with a switch between a checkout before and after a change"></td>
<td width="50%"><b>Annotated screenshots</b><br><img src="docs/images/annotated.png" alt="A question with a chart and two labeled arrows on it"></td>
</tr>
<tr>
<td><b>Diffs</b><br><img src="docs/images/diff.png" alt="A question with a code change, added and removed lines colored"></td>
<td><b>Tables</b><br><img src="docs/images/table.png" alt="A question with a table that compares two options"></td>
</tr>
</table>

Cards also show alternatives side by side and several pictures as a carousel.

## Install

You need Pi Roam 1.12 or later.

```sh
pi-roam plugin install git:github.com/eliliam/pi-roam-decision-cards
```

Then ask an agent: "Send me an example decision card." From then on, agents use cards when they need a decision.

Like every Pi Roam plugin, it can access your Pi's data. It sends nothing to other services.

---

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Report a problem](https://github.com/eliliam/pi-roam-decision-cards/issues) · [MIT license](LICENSE)
