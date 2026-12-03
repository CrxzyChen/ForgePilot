# Window input validation

For window-control changes, exercise the affected pause, step, resume or held-input
transitions in the affected host's actual window (Studio or Player). Check both
hosts when shared behavior changes or cross-host acceptance requires it; a
Studio-only change does not require a new standalone build. Record how input reached the application:
posted window messages test that dispatch path, not physical keyboard delivery,
focus transitions or input latency. Test those separately when they are affected
or explicitly required; a successful replay does not establish their performance.
