;;; org-reminders-batch.el --- org alerts while Emacs is not running  -*- lexical-binding: t; -*-

;; Run by org-reminders-check (via launchd on macOS, a systemd user timer on
;; Linux) as:
;;   Emacs --batch -Q -l org-reminders-batch.el -f my/rb-run
;; It mirrors what init.el does inside a running Emacs: timed items alert about
;; 15 minutes before and again when due, and overdue/due-today items are
;; summarised once a day after 09:00.  Each alert is recorded in a small state
;; file so it is only shown once.
;;
;; Environment overrides (used for testing):
;;   ORG_REMINDER_FILES  colon-separated list of org files
;;   ORG_REMINDER_STATE  state directory

(require 'org)
(require 'org-agenda)
(require 'appt)
(require 'cl-lib)
(require 'seq)

(defvar my/rb-files
  (let ((env (getenv "ORG_REMINDER_FILES")))
    (if env (split-string env ":" t) '("~/org/inbox.org" "~/org/tasks.org")))
  "Org files to watch; keep in step with `org-agenda-files' in init.el.")

(defvar my/rb-state-dir
  (file-name-as-directory
   (expand-file-name (or (getenv "ORG_REMINDER_STATE") "~/.local/state/org-reminders"))))

(defun my/rb-state-file ()
  (expand-file-name (format-time-string "%Y-%m-%d") my/rb-state-dir))

(defun my/rb-seen-p (key)
  (let ((f (my/rb-state-file)))
    (and (file-exists-p f)
         (with-temp-buffer
           (insert-file-contents f)
           (member key (split-string (buffer-string) "\n" t))))))

(defun my/rb-mark (key)
  (make-directory my/rb-state-dir t)
  (write-region (concat key "\n") nil (my/rb-state-file) t 'silent))

(defun my/rb-prune-state ()
  "Delete state files from earlier days."
  (when (file-directory-p my/rb-state-dir)
    (dolist (f (directory-files my/rb-state-dir t "\\`[0-9]\\{4\\}-[0-9][0-9]-[0-9][0-9]\\'"))
      (unless (string= (file-name-nondirectory f) (format-time-string "%Y-%m-%d"))
        (delete-file f)))))

(defun my/rb-notify (title message)
  "Show MESSAGE as a desktop notification titled TITLE.
macOS: osascript.  Linux/KDE: the D-Bus notification service (built in),
else notify-send, else kdialog.  Falls through if one fails."
  (cond
   ((eq system-type 'darwin)
    (call-process "osascript" nil nil nil
                  "-e" "on run argv"
                  "-e" "display notification (item 1 of argv) with title (item 2 of argv)"
                  "-e" "end run" message title))
   (t
    (or (ignore-errors
          (require 'notifications)
          (notifications-notify :title title :body message :app-name "Emacs org")
          t)
        (and (executable-find "notify-send")
             (eq 0 (call-process "notify-send" nil nil nil title message)))
        (and (executable-find "kdialog")
             (eq 0 (call-process "kdialog" nil nil nil "--title" title
                                 "--passivepopup" message "10")))
        (message "%s: %s" title message)))))

(defun my/rb-clean (text)
  (replace-regexp-in-string
   "\\`\\(?:[0-9]\\{1,2\\}:[0-9]\\{2\\} +\\)?\\(?:\\(?:TODO\\|NEXT\\|WAITING\\) +\\)?" ""
   (substring-no-properties (format "%s" text))))

(defun my/rb-summary ()
  (let ((titles nil))
    (dolist (kind '("DEADLINE" "SCHEDULED"))
      (org-map-entries
       (lambda () (push (org-get-heading t t t t) titles))
       (format "%s<=\"<today>\"/TODO|NEXT|WAITING" kind)
       'agenda))
    (setq titles (delete-dups (nreverse titles)))
    (when titles
      (my/rb-notify (format "%d due or overdue" (length titles))
                    (mapconcat #'identity (seq-take titles 3) "; ")))))

(defun my/rb-run ()
  (let ((files (seq-filter #'file-exists-p (mapcar #'expand-file-name my/rb-files))))
    (when files
      (my/rb-prune-state)
      (setq org-agenda-files files
            org-agenda-skip-scheduled-if-done t
            org-agenda-skip-deadline-if-done t)
      (let ((inhibit-message t)) (org-agenda-to-appt t))
      (let* ((now (decode-time))
             (nowmin (+ (* 60 (decoded-time-hour now)) (decoded-time-minute now))))
        ;; Timed items: "soon" within 15 minutes, "now" up to 10 minutes late.
        (dolist (e appt-time-msg-list)
          (let* ((at (car (car e)))
                 (diff (- at nowmin))
                 (text (my/rb-clean (cadr e)))
                 (stage (cond ((and (> diff 0) (<= diff 15)) "soon")
                              ((and (<= diff 0) (>= diff -10)) "now")))
                 (key (format "%s|%d|%s" stage at text)))
            (when (and stage (not (my/rb-seen-p key)))
              (my/rb-notify "Reminder"
                            (if (equal stage "now")
                                (format "Now: %s" text)
                              (format "In %d min: %s" diff text)))
              (my/rb-mark key))))
        ;; Daily summary, after 09:00.
        (when (and (>= (decoded-time-hour now) 9) (not (my/rb-seen-p "summary")))
          (my/rb-summary)
          (my/rb-mark "summary"))))))

;;; org-reminders-batch.el ends here
