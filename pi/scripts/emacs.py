import re, subprocess, sys

op = sys.argv[1]
if op == 'buffers':
    form = '(my/pi-buffers)'
elif op in ('diagnostics', 'capture'):
    text = sys.stdin.read().rstrip('\n')
    if not text or not text.isprintable() or len(text) > 500:
        sys.exit('Expected one printable line of at most 500 characters')
    # Only numeric character codes enter the Lisp expression.
    form = f"(my/pi-{op} (string {' '.join(str(ord(c)) for c in text)}))"
elif op == 'remind':
    lines = [l for l in sys.stdin.read().rstrip('\n').split('\n') if l.strip()]
    if not 1 <= len(lines) <= 2 or any(not l.isprintable() or len(l) > 240 for l in lines):
        sys.exit('Expected a title line, optionally a "YYYY-MM-DD HH:MM[ private]" line')
    title = ' '.join(str(ord(c)) for c in lines[0]) if len(lines) > 1 else ''
    private = 'nil'
    when = 'nil'
    if len(lines) == 2:
        m = re.fullmatch(r'(\d{4}-\d{2}-\d{2} \d{2}:\d{2})( private)?', lines[1].strip())
        if not m:
            sys.exit('Second line must be "YYYY-MM-DD HH:MM" or "YYYY-MM-DD HH:MM private"')
        when = f'"{m.group(1)}"'
        private = 't' if m.group(2) else 'nil'
    if not title or when == 'nil':
        sys.exit('Expected a title line and a date line')
    form = f'(my/pi-remind (string {title}) {when} {private})'
else:
    sys.exit('Expected buffers, diagnostics, capture or remind')
sys.exit(subprocess.run(['emacsclient', '-e', form], timeout=15).returncode)
