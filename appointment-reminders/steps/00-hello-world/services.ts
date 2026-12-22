import { Register, Service, handler, t } from '@3flows/platform';

@Register()
export class AppointmentsService extends Service {
    handlers() {
        return [
            handler('hello')
                .input(t.object({ name: t.string() }))
                .output(t.object({ message: t.string() }))
                .changes()
                .do(async ({ name }) => {
                    return { message: `Hello ${name}, welcome to appointment reminders!` };
                })
        ];
    }
}
