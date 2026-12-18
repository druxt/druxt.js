`options` was an early mechanism for configuring field slots, replaced by the
[component suggestion system](/explanation/component-resolution) in `0.5.0`.
The module no longer reads it, so passing it has no effect. Create a
wrapper component instead of configuring options.
