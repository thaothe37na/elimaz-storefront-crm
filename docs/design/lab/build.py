# Builds site/elimaz-lab.html (the viewable lab, not committed) from the base lab plus src/full.css and src/full.js.
import pathlib
root = pathlib.Path(__file__).parent
base = (root / "elimaz-lab.before-p10.html").read_text()
css = (root / "src/full.css").read_text()
js = (root / "src/full.js").read_text()
i = base.index("</style>") + len("</style>")
out = base[:i] + '\n<style id="full-css">\n' + css + "</style>" + base[i:]
j = out.rindex("</script>") + len("</script>")
out = out[:j] + '\n<script id="full-js">\n' + js + "</script>\n" + out[j:]
(root / "site").mkdir(exist_ok=True)
(root / "site/elimaz-lab.html").write_text(out)
print(len(out))
