;;; pi-workbench.el --- Local Pilish helpers -*- lexical-binding: t; -*-
(defvar my/pi-notify-seconds 60 "Minimum Pilish run duration; nil disables notifications.")
(defun my/pi-return (started ended)
  (when (and my/pi-notify-seconds (>= (- ended started) my/pi-notify-seconds))
    (let ((text (format "Pi returned after %ds" (- ended started))))
      (message "%s" text)
      (when (executable-find "notify-send")
        (ignore-errors (start-process "pi-notice" nil "notify-send" "Pilish" text))))))
(with-eval-after-load 'pilish-render
  (when (fboundp 'pilish--display-run-return)
    (advice-add 'pilish--display-run-return :after #'my/pi-return)))

(defun my/pi-buffers ()
  "Return local file buffer metadata, never buffer contents."
  (let (rows)
    (dolist (buf (buffer-list) (nreverse rows))
      (with-current-buffer buf
        (when (and buffer-file-name (not (file-remote-p buffer-file-name)))
          (push (list (buffer-name) major-mode (if (buffer-modified-p) 'modified 'saved)
                      (line-number-at-pos) (and (get-buffer-window buf t) 'visible)) rows))))))

(defun my/pi-diagnostics (name)
  (with-current-buffer (or (get-buffer name) (error "No such buffer"))
    (unless (bound-and-true-p flymake-mode) (error "Flymake is off"))
    (mapcar (lambda (d) (list (line-number-at-pos (flymake-diagnostic-beg d))
                              (flymake-diagnostic-type d) (flymake-diagnostic-text d)))
            (flymake-diagnostics))))

(defvar my/pi-calendar-file "~/org/calendar.org"
  "Org file synced two-ways with the calendar server.")


(defun my/pi--org-append-todo (file title schedule &optional tags)
  "Append one TODO with TITLE to FILE, optionally with a SCHEDULED org
timestamp and TAGS like \":private:\".  Refuses to write when a stale or
unsaved buffer exists."
  (require 'org)
  (when (or (string-blank-p title) (string-match-p "[[:cntrl:]]" title))
    (error "Expected one-line title"))
  (with-current-buffer (find-file-noselect (expand-file-name file))
    (when (or (buffer-modified-p) (not (verify-visited-file-modtime (current-buffer))))
      (error "Save or revert %s first" file))
    (save-restriction
      (widen)
      (save-excursion
        (goto-char (point-max))
        (unless (bolp) (insert "\n"))
        (insert "* TODO " title (if tags (concat " " tags) "") "\n")
        (if schedule
            (insert "  SCHEDULED: " schedule "\n")
          (insert "  " (format-time-string "[%Y-%m-%d %a %H:%M]") "\n"))
        (save-buffer)))))

(defun my/pi-capture (title)
  "Append one plain TODO, refusing stale or unsaved inbox buffers."
  (my/pi--org-append-todo org-default-notes-file title nil)
  'captured)

(defun my/pi-remind (title date &optional private)
  "Append one TODO with a SCHEDULED org timestamp for DATE (\"YYYY-MM-DD
HH:MM\").  With PRIVATE, use `my/pi-calendar-file' and tag the entry
:private: so org-caldav marks it CLASS:PRIVATE on the server (and it stays
visible in your local agenda and reminder timers).  Returns the file and
the timestamp."
  (require 'parse-time)
  (pcase-let ((`(,_sec ,min ,hour ,day ,mon ,year . ,rest) (parse-time-string date)))
    (unless (and year mon day min hour)
      (error "Date must look like YYYY-MM-DD HH:MM"))
    (let* ((time (encode-time 0 (if (numberp min) min 0) hour day mon year))
           (stamp (format-time-string "<%Y-%m-%d %a %H:%M>" time)))
      (if private
          ;; Synced to the calendar marked private, styled locally like a normal dash item
          (my/pi--org-append-todo my/pi-calendar-file title stamp ":private:")
        (my/pi--org-append-todo org-default-notes-file title stamp))
      ;; Report only the file base + timestamp, never the content
      (list 'scheduled (file-name-nondirectory (if private my/pi-calendar-file org-default-notes-file)) stamp))))

;; Calendar "private" tag: org-caldav exports `:private:' Org tags as
;; CATEGORIES:private; rewrite those VEVENTs to have CLASS:PRIVATE so the
;; remote calendar marks them private too.
(defun my/pi-ics-mark-private-class (buf)
  "In ICS buffer BUF, add CLASS:PRIVATE to events whose CATEGORIES include private."
  (with-current-buffer buf
    (save-excursion
      (goto-char (point-min))
      (while (re-search-forward "^CATEGORIES:\\(.*\\)$" nil t)
        (let ((cats (match-string 1)))
          (when (string-match-p "\\bprivate\\b" cats)
            (end-of-line)
            (unless (looking-at-p "\nCLASS:")
              (insert "\nCLASS:PRIVATE")))))))
  buf)
(with-eval-after-load 'org-caldav
  (advice-add 'org-caldav-generate-ics :filter-return
              #'my/pi-ics-mark-private-class))
;;;; Chat window styling
;; Pilish renders Markdown through md-ts-mode, which nothing else uses on this
;; machine, so its faces can be restyled freely.  Foregrounds inherit theme
;; faces so they follow a theme change; the one literal colour is bg-dim from
;; the modus-vivendi-tinted palette.

;; "You" / "Assistant" turn labels are setext H1 and a reply's own headings
;; H2+: keep them at body text size, and make section headings upright
;; instead of the theme's bold italic.
(with-eval-after-load 'md-ts-mode
  (set-face-attribute 'md-ts-heading-1 nil
                      :inherit 'font-lock-keyword-face :height 'unspecified)
  (set-face-attribute 'md-ts-heading-2 nil :height 'unspecified :slant 'normal)
  (set-face-attribute 'md-ts-heading-3 nil :height 'unspecified :slant 'normal)
  ;; Code: a quiet background, extended to the column edge so fenced blocks
  ;; read as blocks.
  (set-face-attribute 'md-ts-code nil :background "#1d2235" :extend t)
  ;; Thinking arrives as block quotes: dimmed and upright, not italic.
  (set-face-attribute 'md-ts-block-quote nil :inherit 'shadow :slant 'normal))

(defvar my/pilish-body-width 100
  "Column width of the Pilish chat and input buffers.")

(defun my/pilish-comfortable ()
  "Centre a Pilish buffer in a readable column with slightly looser lines.
Olivetti keeps Pilish's left margin for its disclosure triangles, and its
margins bound the extended code and tool-block backgrounds to the column."
  (setq-local line-spacing 2)
  (my/with-package olivetti
    (setq-local olivetti-body-width my/pilish-body-width)
    (olivetti-mode 1)))

(add-hook 'pilish-chat-mode-hook #'my/pilish-comfortable)
(add-hook 'pilish-input-mode-hook #'my/pilish-comfortable)

;; Ruled turn dividers ("─── You · 12:45 ───────", "─── Assistant ───────").
;; Purely display overlays keyed off Pilish's `pilish-heading' text property,
;; so buffer text, copying, search, and turn navigation stay untouched.
(defvar-local my/pilish--rule-width nil
  "Last column width used to size ruled turn dividers in this buffer.")

(defun my/pilish--rule-width ()
  "Target column width for ruled turn dividers in the current buffer."
  (let* ((win (get-buffer-window (current-buffer) t))
         (win-w (and win (1- (window-body-width win))))
         (cap (1- (or my/pilish-body-width 100))))
    (max 20 (if win-w (min win-w cap) cap))))

(defun my/pilish--heading-face (label)
  "Return the label face for a turn heading with LABEL."
  (pcase label
    ("You"       '(:inherit font-lock-type-face :weight bold :slant normal))
    ("Assistant" '(:inherit font-lock-keyword-face :weight bold :slant normal))
    (_           '(:inherit shadow :weight bold :slant normal))))

(defun my/pilish--decorate-headings (beg end)
  "Apply ruled-header overlays to `pilish-heading' runs between BEG and END."
  (save-excursion
    (save-restriction
      (widen)
      (when (and (> beg (point-min))
                 (get-text-property (1- beg) 'pilish-heading))
        (setq beg (or (previous-single-property-change beg 'pilish-heading)
                      (point-min))))
      (when (and (< end (point-max))
                 (get-text-property end 'pilish-heading))
        (setq end (or (next-single-property-change end 'pilish-heading)
                      (point-max))))
      (remove-overlays beg end 'my/pilish-rule-heading t)
      (let* ((width (or my/pilish--rule-width
                        (setq my/pilish--rule-width (my/pilish--rule-width))))
             (rule-face '(:inherit shadow :weight normal :slant normal))
             (lead (propertize "─── " 'face rule-face))
             (pos beg))
        (while (< pos end)
          (let* ((label (get-text-property pos 'pilish-heading))
                 (next (or (next-single-property-change pos 'pilish-heading nil end)
                           end)))
            (when (and (stringp label) (not (equal label "Pilish")))
              (goto-char pos)
              (let ((line-beg (line-beginning-position))
                    (line-end (min (line-end-position) next)))
                (when (< line-beg line-end)
                  (let* ((text (buffer-substring-no-properties line-beg line-end))
                         (tail-len (max 3 (- width 4 (string-width text) 1)))
                         (tail (propertize (concat " " (make-string tail-len ?─))
                                           'face rule-face))
                         (ov (make-overlay line-beg line-end nil t nil)))
                    (overlay-put ov 'my/pilish-rule-heading t)
                    (overlay-put ov 'evaporate t)
                    (overlay-put ov 'before-string lead)
                    (overlay-put ov 'after-string tail)
                    (overlay-put ov 'face (my/pilish--heading-face label))
                    (when (string-match " · .*\\'" text)
                      (let ((ts-ov (make-overlay (+ line-beg (match-beginning 0))
                                                 line-end nil t nil)))
                        (overlay-put ts-ov 'my/pilish-rule-heading t)
                        (overlay-put ts-ov 'evaporate t)
                        (overlay-put ts-ov 'priority 10)
                        (overlay-put ts-ov 'face
                                     '(:inherit pilish-timestamp
                                       :weight normal :slant normal))))))))
            (setq pos next)))))))

(defun my/pilish--maybe-refresh-rules (&rest _)
  "Recompute ruled turn dividers when the buffer's visible column width changes."
  (when (derived-mode-p 'pilish-transcript-mode)
    (let ((w (my/pilish--rule-width)))
      (unless (eql w my/pilish--rule-width)
        (setq my/pilish--rule-width w)
        (my/pilish--decorate-headings (point-min) (point-max))))))

(defun my/pilish-setup-ruled-headings ()
  "Enable ruled turn dividers in the current Pilish transcript buffer."
  (jit-lock-register #'my/pilish--decorate-headings)
  (add-hook 'window-configuration-change-hook #'my/pilish--maybe-refresh-rules 90 t)
  (setq my/pilish--rule-width (my/pilish--rule-width))
  (my/pilish--decorate-headings (point-min) (point-max)))

(add-hook 'pilish-transcript-mode-hook #'my/pilish-setup-ruled-headings)

;;;; Quiet transcript
;; Pilish folds one section at a time with TAB.  This is the whole-buffer
;; switch: finished tool blocks keep only their header line, and completed
;; thinking collapses to its stub.  TAB still works per block: it reveals or
;; re-hides the tool block at point and keeps Pilish's behaviour elsewhere
;; (thinking blocks, turn folding).  Collapsing is display-only overlays keyed
;; off Pilish's own block markers, so buffer text, copying, search and
;; navigation are untouched.

(defvar my/pilish-quiet-preferred t
  "Whether new Pilish transcripts start with `my/pilish-quiet-mode'.
`my/pilish-toggle-quiet' stores the chosen state here for the Emacs session.")

(defvar my/pilish-quiet-hide-thinking t
  "Whether quiet mode also collapses completed thinking.")

(defvar my/pilish-quiet-tools nil
  "Tool names (\"read\", \"bash\", ...) whose finished blocks quiet mode collapses.
nil means every tool.  Running and failed blocks always stay visible.")

(defvar my/pilish-quiet-indicator " \u2026"
  "Display-only hint shown at the end of a collapsed block's header line.")

(defun my/pilish--quiet-block (pos)
  "Return a plist describing the tool block at POS, or nil.
Fields are :start, :header-end, :end, :tool-name and :overlay, which is
nil for a cooled block in older history."
  (let ((ov (seq-find (lambda (o) (overlay-get o 'pilish-tool-block))
                      (overlays-at pos))))
    (if (and ov (markerp (overlay-get ov 'pilish-header-end)))
        (list :start (overlay-start ov)
              :header-end (marker-position (overlay-get ov 'pilish-header-end))
              :end (overlay-end ov)
              :tool-name (overlay-get ov 'pilish-tool-name)
              :overlay ov)
      (when-let* ((meta (get-text-property pos 'pilish-cold-tool-block)))
        ;; At the first character of a run, previous-single-property-change
        ;; reports the run before it, so only look back from inside a run.
        (let ((start (if (and (> pos (point-min))
                              (equal (get-text-property (1- pos) 'pilish-cold-tool-block)
                                     meta))
                         (or (previous-single-property-change pos 'pilish-cold-tool-block)
                             (point-min))
                       pos)))
          (list :start start
                :header-end (+ start (or (plist-get meta :header-length) 0))
                :end (or (next-single-property-change pos 'pilish-cold-tool-block)
                         (point-max))
                :tool-name (plist-get meta :tool-name)
                :overlay nil))))))

(defun my/pilish--quiet-body (block)
  "Return BLOCK's body overlay, which may be hidden or revealed, or nil.
Only an overlay starting exactly at the body counts, so debris left by a
reload that replaced the transcript is never mistaken for it."
  (seq-find (lambda (o) (and (overlay-get o 'my/pilish-quiet-body)
                             (= (overlay-start o) (plist-get block :header-end))))
            (append (overlays-at (plist-get block :header-end))
                    (overlays-in (plist-get block :header-end) (plist-get block :end)))))

(defun my/pilish--quiet-hints (block)
  "Return quiet mode's hint overlays for BLOCK, where it keeps them."
  (seq-filter (lambda (o) (and (overlay-get o 'my/pilish-quiet-hint)
                               (= (overlay-end o) (plist-get block :header-end))
                               (>= (overlay-start o) (plist-get block :start))))
              (append (overlays-in (plist-get block :start) (plist-get block :header-end))
                      (overlays-at (plist-get block :header-end)))))

(defun my/pilish--quiet-ensure (block)
  "Return BLOCK's body overlay, creating or refitting it to the body.
The overlay outlives Pilish's rewrites of the body: it shrinks to nothing
when the old text is deleted and stretches over the replacement, which is
how a block opened by hand stays open."
  (let ((beg (plist-get block :header-end))
        (end (plist-get block :end))
        (body (my/pilish--quiet-body block)))
    (if body
        (progn
          (unless (and (= (overlay-start body) beg) (= (overlay-end body) end))
            (move-overlay body beg end))
          body)
      (setq body (make-overlay beg end nil nil t)) ; the end advances over inserted text
      (overlay-put body 'my/pilish-quiet t)
      (overlay-put body 'my/pilish-quiet-body t)
      (overlay-put body 'invisible t)
      body)))

(defun my/pilish--quiet-set-hint (block on)
  "Show the header hint of BLOCK when ON, and remove it otherwise.
A header rewrite by Pilish can leave the old hint empty and misplaced;
it is refitted or dropped here, before the next redisplay."
  (let ((beg (plist-get block :header-end)))
    (dolist (o (my/pilish--quiet-hints block))
      (unless (and on (= (overlay-start o) (1- beg)) (= (overlay-end o) beg))
        (delete-overlay o)))
    (when (and on my/pilish-quiet-indicator (> beg (plist-get block :start))
               (null (my/pilish--quiet-hints block)))
      (let ((hint (make-overlay (1- beg) beg nil nil nil)))
        (overlay-put hint 'my/pilish-quiet t)
        (overlay-put hint 'my/pilish-quiet-hint t)
        (overlay-put hint 'before-string
                     (propertize my/pilish-quiet-indicator
                                 'face '(:inherit shadow :slant normal)))))))

(defun my/pilish--quiet-hidden-p (block)
  "Return non-nil when BLOCK's body is collapsed."
  (when-let* ((body (my/pilish--quiet-body block)))
    (overlay-get body 'invisible)))

(defun my/pilish--quiet-eligible-p (block)
  "Return non-nil when BLOCK may be collapsed: finished, not failed, wanted."
  (let ((ov (plist-get block :overlay)))
    (and (> (plist-get block :end) (plist-get block :header-end))
         (or (null my/pilish-quiet-tools)
             (member (plist-get block :tool-name) my/pilish-quiet-tools))
         ;; Live blocks count once Pilish marks them successful; cooled blocks
         ;; are always finished.
         (or (null ov) (eq (overlay-get ov 'face) 'pilish-tool-block-success)))))

(defun my/pilish--quiet-hide (block)
  "Collapse BLOCK, leaving its header line with a trailing hint."
  (overlay-put (my/pilish--quiet-ensure block) 'invisible t)
  (my/pilish--quiet-set-hint block t))

(defun my/pilish-quiet-reveal (block)
  "Show BLOCK's body but remember it as opened by hand."
  (overlay-put (my/pilish--quiet-ensure block) 'invisible nil)
  (my/pilish--quiet-set-hint block nil))

(defun my/pilish--quiet-remove (block)
  "Forget quiet mode's overlays for BLOCK, showing whatever Pilish painted."
  (dolist (o (overlays-in (plist-get block :start) (plist-get block :end)))
    (when (overlay-get o 'my/pilish-quiet) (delete-overlay o))))

(defun my/pilish--quiet-drop-foreign (beg end blocks)
  "Delete quiet overlays overlapping BEG..END that belong to no block of BLOCKS.
A block owns a body overlay starting at its header end, empty or not, and
hints ending there.  Anything else of ours is debris, typically left when a
reload replaced the whole transcript, and would hide text if kept."
  (let ((ends (mapcar (lambda (b) (plist-get b :header-end)) blocks)))
    (dolist (o (append (overlays-in beg end)
                       (and (< end (point-max)) (overlays-at end))))
      (when (overlay-get o 'my/pilish-quiet)
        (unless (if (overlay-get o 'my/pilish-quiet-hint)
                    (memq (overlay-end o) ends)
                  (memq (overlay-start o) ends))
          (delete-overlay o))))))

(defun my/pilish--quiet-sync (block)
  "Bring BLOCK in line with quiet mode, leaving a hand-revealed block alone."
  (if (and my/pilish-quiet-mode (my/pilish--quiet-eligible-p block))
      (if (my/pilish--quiet-body block)
          (if (my/pilish--quiet-hidden-p block)
              (my/pilish--quiet-hide block)
            (my/pilish-quiet-reveal block))
        (my/pilish--quiet-hide block))
    (my/pilish--quiet-remove block)))

(defun my/pilish--quiet-blocks-in (beg end)
  "Return the tool blocks overlapping BEG..END, in buffer order."
  (let ((pos beg) blocks)
    (while (< pos end)
      (let ((block (my/pilish--quiet-block pos)))
        (if block
            (progn (push block blocks)
                   (setq pos (max (1+ pos) (plist-get block :end))))
          (setq pos (min end
                         (1+ (min (or (next-single-property-change
                                       pos 'pilish-cold-tool-block nil end)
                                      end)
                                  (or (next-overlay-change pos) end))))))))
    (nreverse (delete-dups blocks))))

(defun my/pilish--quiet-sweep (beg end)
  "Sync every tool block overlapping BEG..END with quiet mode."
  (save-excursion
    (save-restriction
      (widen)
      ;; A rewrite may begin inside a block that starts before BEG.
      (let* ((start (if-let* ((block (my/pilish--quiet-block beg)))
                        (plist-get block :start)
                      beg))
             (blocks (my/pilish--quiet-blocks-in start end)))
        (my/pilish--quiet-drop-foreign start end blocks)
        (dolist (block blocks)
          (my/pilish--quiet-sync block))))))

(defvar-local my/pilish--quiet-dirty nil
  "Changed regions of this buffer, as marker pairs, awaiting a quiet sweep.")

(defun my/pilish--quiet-after-change (beg end _len)
  "Remember BEG..END for the sweep before the next redisplay.
Pilish adds a cooled block's text properties only after inserting its text,
so the work cannot happen here and now."
  (when my/pilish-quiet-mode
    (setq my/pilish--quiet-dirty
          (cons (cons (copy-marker beg) (copy-marker end))
                (seq-take my/pilish--quiet-dirty 31)))))

(defun my/pilish--quiet-pre-redisplay (_window)
  "Sync the blocks in the regions changed since the last redisplay."
  (when (and my/pilish-quiet-mode my/pilish--quiet-dirty)
    (let ((regions (nreverse my/pilish--quiet-dirty)))
      (setq my/pilish--quiet-dirty nil)
      (dolist (region regions)
        (when (< (car region) (cdr region))
          (my/pilish--quiet-sweep (car region) (cdr region)))))))

(defun my/pilish--quiet-finalized (overlay)
  "Collapse OVERLAY's tool block, which Pilish has just finished.
Runs from `pilish-tool-block-finalize-functions'."
  (when (and my/pilish-quiet-mode
             (buffer-live-p (overlay-buffer overlay)))
    (when-let* ((block (my/pilish--quiet-block (overlay-start overlay))))
      (my/pilish--quiet-sync block))))

(defun my/pilish--quiet-set-thinking (mode)
  "Set completed-thinking display to MODE (`hidden' or `visible') quietly."
  (when my/pilish-quiet-hide-thinking
    (condition-case nil
        (if (derived-mode-p 'pilish-chat-mode)
            (let ((inhibit-message t)) (pilish--set-chat-thinking-display mode))
          (setq pilish--thinking-display mode)
          (pilish--apply-thinking-display-to-completed-blocks mode))
      (error nil))))

(defun my/pilish-quiet-refresh ()
  "Collapse or reveal every tool block as `my/pilish-quiet-mode' requires."
  (save-excursion
    (save-restriction
      (widen)
      (let ((blocks (my/pilish--quiet-blocks-in (point-min) (point-max))))
        (my/pilish--quiet-drop-foreign (point-min) (point-max) blocks)
        (dolist (block blocks)
          (my/pilish--quiet-sync block)))))
  (setq my/pilish--quiet-dirty nil)
  ;; Never leave point or a window point inside text that just became hidden.
  (let ((outside (lambda (pos)
                   (if-let* ((ov (seq-find (lambda (o) (and (overlay-get o 'my/pilish-quiet-body)
                                                             (overlay-get o 'invisible)))
                                           (overlays-at pos))))
                       (overlay-start ov)
                     pos))))
    (goto-char (funcall outside (point)))
    (dolist (window (get-buffer-window-list nil nil t))
      (let ((pos (window-point window)))
        (unless (eql pos (funcall outside pos))
          (set-window-point window (funcall outside pos)))))))

(defvar-keymap my/pilish-quiet-mode-map
  "TAB"     #'my/pilish-quiet-toggle-section
  "<tab>"   #'my/pilish-quiet-toggle-section)

(define-minor-mode my/pilish-quiet-mode
  "Collapse finished tool blocks to their header line in this Pilish transcript.
Completed thinking collapses too when `my/pilish-quiet-hide-thinking' is
non-nil.  TAB reveals or re-hides the tool block at point; elsewhere it keeps
Pilish's behaviour.  Failed and still-running blocks stay visible."
  :lighter " Quiet"
  (if my/pilish-quiet-mode
      (progn
        (setq my/pilish-quiet-preferred t)
        (add-hook 'after-change-functions #'my/pilish--quiet-after-change nil t)
        (add-hook 'pre-redisplay-functions #'my/pilish--quiet-pre-redisplay nil t)
        (add-hook 'pilish-tool-block-finalize-functions #'my/pilish--quiet-finalized nil t)
        (my/pilish--quiet-set-thinking 'hidden)
        (my/pilish-quiet-refresh))
    (setq my/pilish-quiet-preferred nil)
    (remove-hook 'after-change-functions #'my/pilish--quiet-after-change t)
    (remove-hook 'pre-redisplay-functions #'my/pilish--quiet-pre-redisplay t)
    (remove-hook 'pilish-tool-block-finalize-functions #'my/pilish--quiet-finalized t)
    (my/pilish--quiet-set-thinking 'visible)
    (my/pilish-quiet-refresh)))

(defun my/pilish-quiet-toggle-section ()
  "Reveal or re-hide the finished tool block at point.
Anywhere else, run `pilish-toggle-tool-section' as usual."
  (interactive)
  (let ((block (my/pilish--quiet-block (point))))
    (if (not (and block (my/pilish--quiet-eligible-p block)))
        (call-interactively #'pilish-toggle-tool-section)
      (if (my/pilish--quiet-hidden-p block)
          (my/pilish-quiet-reveal block)
        (my/pilish--quiet-hide block)))))

(defun my/pilish-toggle-quiet (&optional arg)
  "Toggle `my/pilish-quiet-mode' for this session's chat buffer.
With a prefix argument, turn it on (or off with a zero argument).  From
the input buffer, act on the linked chat buffer.  New sessions start the
way this one ends up."
  (interactive (list current-prefix-arg))
  (let ((buffer (if (derived-mode-p 'pilish-input-mode)
                    (and (buffer-live-p pilish--chat-buffer) pilish--chat-buffer)
                  (current-buffer))))
    (unless (buffer-live-p buffer)
      (user-error "No Pilish chat buffer"))
    (with-current-buffer buffer
      (my/pilish-quiet-mode (if arg (prefix-numeric-value arg) 'toggle)))))

(defun my/pilish-quiet-maybe-enable ()
  "Start a new Pilish transcript quiet when the last one was."
  (when my/pilish-quiet-preferred
    (my/pilish-quiet-mode 1)))

(add-hook 'pilish-transcript-mode-hook #'my/pilish-quiet-maybe-enable)
(with-eval-after-load 'pilish
  (define-key pilish-chat-mode-map (kbd "t") #'my/pilish-toggle-quiet)
  (define-key pilish-chat-mode-map (kbd "C-c C-v") #'my/pilish-toggle-quiet)
  (define-key pilish-input-mode-map (kbd "C-c C-v") #'my/pilish-toggle-quiet)
  ;; Thinking is stubbed by default; quiet mode manages it per buffer from
  ;; here on, so a new buffer's first blocks already match.
  (setq pilish-thinking-display 'hidden))

;; Refresh any already-open Pilish transcripts when this file is reloaded.
(dolist (buf (buffer-list))
  (when (buffer-live-p buf)
    (with-current-buffer buf
      (when (derived-mode-p 'pilish-transcript-mode)
        (my/pilish-setup-ruled-headings)
        (my/pilish-quiet-maybe-enable)))))

;;;; Agenda brief for Pi
;; The workbench extension (~/.pi/agent/extensions/workbench/) asks the running
;; Emacs for this before each Pi run in ~/org: the date, the Org buffers with
;; unsaved changes, and the open entries of the agenda files that carry a date,
;; earliest first.  `emacsclient -e' prints the JSON string.

(defvar my/pi-brief-days 7
  "Days ahead that `my/pi-agenda-brief' covers.  Overdue items are always included.")

(defvar my/pi-brief-max 25
  "Most entries `my/pi-agenda-brief' returns.  The rest are only counted.")

(defvar my/pi--brief-entries nil
  "Collector for one `my/pi-agenda-brief' call.")

(defun my/pi--brief-next-repeat (time timestamp)
  "Advance TIME by TIMESTAMP's repeater until it is not before today.
Returns TIME unchanged when TIMESTAMP has no repeater."
  (if (not (string-match "\\([+.]?\\)\\+\\([0-9]+\\)\\([hdwmy\\]\\)" timestamp))
      time
    (let* ((unit (match-string 3 timestamp))
           (amount (string-to-number (match-string 2 timestamp)))
           (step (pcase unit (`"h" (* 3600 amount)) (`"d" (* 86400 amount)) (`"w" (* 604800 amount))))
           (start-of-today (encode-time (append '(0 0 0) (nthcdr 3 (decode-time (current-time))))))
           (fields (decode-time time))
           (guard 0))
      (while (and (< guard 1000) (time-less-p (encode-time fields) start-of-today))
        (setq guard (1+ guard))
        (if step
            (setq fields (decode-time (time-add (encode-time fields) step)))
          ;; Months and years: encode-time normalises an overflowing month.
          (if (equal unit "m")
              (setf (nth 4 fields) (+ (nth 4 fields) amount))
            (setf (nth 5 fields) (+ (nth 5 fields) amount)))))
      (encode-time fields))))

(defun my/pi--brief-add (kind timestamp limit)
  "Add the entry at point to `my/pi--brief-entries' as KIND when TIMESTAMP
is present and not after LIMIT (a time value)."
  (when timestamp
    (let ((time (org-time-string-to-time timestamp)))
      (when (equal kind "EVENT")
        (setq time (my/pi--brief-next-repeat time timestamp)))
      (when (not (time-less-p limit time))
        (push (list kind
                    (format-time-string "%Y-%m-%d" time)
                    (if (string-match-p "[0-9][0-9]?:[0-9][0-9]" timestamp)
                        (format-time-string "%H:%M" time)
                      "")
                    (or (org-get-todo-state) "")
                    ;; Control characters would print as octal escapes, which is not JSON.
                    (replace-regexp-in-string "[[:cntrl:]]" " "
                                              (org-link-display-format (org-get-heading t t t t)))
                    (file-name-nondirectory (buffer-file-name)))
              my/pi--brief-entries)))))

(defun my/pi--brief-collect (limit)
  "Add the entry at point to `my/pi--brief-entries' when it is dated by LIMIT.
SCHEDULED and DEADLINE count, and so does the first active timestamp of the
entry (a calendar event).  Entries tagged :private: and entries in a done
state are skipped."
  (let ((todo (org-get-todo-state)))
    (unless (or (member "private" (org-get-tags))
                (and todo (member todo org-done-keywords)))
      (my/pi--brief-add "SCHEDULED" (org-entry-get (point) "SCHEDULED") limit)
      (my/pi--brief-add "DEADLINE" (org-entry-get (point) "DEADLINE") limit)
      (my/pi--brief-add "EVENT" (org-entry-get (point) "TIMESTAMP") limit))))

(defun my/pi-agenda-brief (&optional files)
  "Return a JSON string for the Pi workbench briefing.
It holds the date, the Org buffers with unsaved changes, and the open dated
entries of FILES (default: the existing agenda files) within
`my/pi-brief-days' or overdue."
  (let* ((my/pi--brief-entries nil)
         (limit (time-add nil (* 86400 (1+ my/pi-brief-days))))
         (org-agenda-files (or files (my/org-agenda-files-existing)))
         (entries
          (progn
            (when org-agenda-files
              (org-map-entries (lambda () (my/pi--brief-collect limit)) nil 'agenda))
            (sort my/pi--brief-entries
                  (lambda (a b)
                    (string-lessp (concat (nth 1 a) " " (nth 2 a))
                                  (concat (nth 1 b) " " (nth 2 b)))))))
         (shown (seq-take entries my/pi-brief-max))
         (unsaved
          (seq-keep
           (lambda (buffer)
             (with-current-buffer buffer
               (when (and buffer-file-name (buffer-modified-p)
                          (string-prefix-p
                           (file-name-as-directory (file-truename org-directory))
                           (file-truename buffer-file-name)))
                 (file-name-nondirectory buffer-file-name))))
           (buffer-list))))
    (json-serialize
     (list :today (format-time-string "%Y-%m-%d")
           :date (format-time-string "%A %Y-%m-%d")
           :now (format-time-string "%H:%M")
           :unsaved (vconcat unsaved)
           :entries (vconcat
                     (mapcar (lambda (entry)
                               (list :kind (nth 0 entry) :date (nth 1 entry) :time (nth 2 entry)
                                     :todo (nth 3 entry) :heading (nth 4 entry) :file (nth 5 entry)))
                             shown))
           :more (- (length entries) (length shown))))))

(provide 'pi-workbench)
