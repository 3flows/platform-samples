# When an appointment may be cancelled. Compiled to WebAssembly, which is what the platform runs:
#   opa build -t wasm -e appointments/cancel appointments.rego && tar -xzf bundle.tar.gz /policy.wasm && mv policy.wasm appointments.wasm
package appointments

# Not decided otherwise: no.
default cancel := {
	"effect": "deny",
	"reason": "an appointment can be cancelled up to 24 hours before it starts; please call reception",
	"code": "too-late",
}

# A day ahead or more: yes, and the customer hears about it.
cancel := {
	"effect": "permit",
	"obligations": [{"type": "notify-customer"}],
} if {
	input.action == "appointment.cancel"
	input.resource.hoursAhead >= 24
}
