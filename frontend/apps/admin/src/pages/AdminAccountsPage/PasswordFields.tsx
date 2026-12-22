interface PasswordFieldsProps {
  value: string;
  repeated: string;
  onChange: (value: string) => void;
  onRepeatedChange: (value: string) => void;
}

export const PASSWORD_HINT = 'Heslo: aspoň 12 znakov.';

/** What is wrong with a new password, or null. The server checks the same. */
export function passwordProblem(value: string, repeated: string): string | null {
  if (value.length < 12) return 'Heslo musí mať aspoň 12 znakov.';
  if (new TextEncoder().encode(value).length > 72) return 'Heslo je príliš dlhé, skráťte ho.';
  return value === repeated ? null : 'Heslá sa nezhodujú.';
}

export function PasswordFields({ value, repeated, onChange, onRepeatedChange }: PasswordFieldsProps) {
  const common = {
    type: 'password',
    autoComplete: 'new-password',
    required: true,
    minLength: 12,
    maxLength: 72,
  } as const;
  return (
    <>
      <label>
        Nové heslo
        <input {...common} value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
      <label>
        Zopakujte heslo
        <input {...common} value={repeated} onChange={(event) => onRepeatedChange(event.target.value)} />
      </label>
    </>
  );
}
