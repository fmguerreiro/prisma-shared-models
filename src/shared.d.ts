import type { Contract, SqlStorage } from '@prisma/orm-postgres/contract-types';
import type {
  CreateInput, DefaultModelRow, ScalarUpdateInput, ShorthandWhereFilter,
} from '@prisma/orm-postgres/orm-client';

type Database = Contract<SqlStorage>;
type Models<C extends Database> = C['domain']['namespaces']['public']['models'];
type Model<C extends Database> = keyof Models<C> & string;
type Fields<C extends Database, M extends Model<C>> = Models<C>[M]['fields'];

// Compare the contract descriptors, not JS values: e.g. Int and Float both map to number.
type Mixed<T, All = T> = T extends unknown ? [All] extends [T] ? false : true : never;
type Common<C extends Database, M extends Model<C>> = {
  [K in keyof Fields<C, M>]: true extends Mixed<Fields<C, M>[K]> ? never : K;
}[keyof Fields<C, M>] & string;

type SharedFields<C extends Database, M extends Model<C>, T> = Pick<T, Common<C, M> & keyof T>;
type Row<C extends Database, M extends Model<C>> = SharedFields<C, M,
  M extends unknown ? DefaultModelRow<C, M, 'public'> : never
>;

// Excess property checks alone miss extra keys on variables and union members.
type Exact<T, Shape> = T & Record<Exclude<T extends unknown ? keyof T : never, keyof Shape>, never>;

type Intersection<T> = (T extends unknown ? (value: T) => void : never) extends
  (value: infer I) => void ? I : never;
type Create<C extends Database, M extends Model<C>, T = Intersection<
  M extends unknown ? CreateInput<C, M, 'public'> : never
>> = SharedFields<C, M, T> extends T ? SharedFields<C, M, T> : never;
type Update<C extends Database, M extends Model<C>> = SharedFields<C, M, Intersection<
  M extends unknown ? ScalarUpdateInput<C, M, 'public'> : never
>>;
type NonEmpty<T> = { [K in keyof T]-?: { [P in K]-?: Exclude<T[P], undefined> } }[keyof T];
type Where<C extends Database, M extends Model<C>, T = Intersection<
  M extends unknown ? ShorthandWhereFilter<C, 'public', M> : never
>> = SharedFields<C, M, T> & NonEmpty<SharedFields<C, M, T>>;

// Prisma's UniqueKeyFieldList allows repeated names. Preserve the actual column tuples instead.
type Tables<C extends Database> = C['storage']['namespaces']['public']['entries']['table'];
type Columns<T> = T extends { columns: infer K extends readonly string[] } ? K : never;
type Keys<T> = (T extends { primaryKey: infer P } ? Columns<P> : never)
  | (T extends { uniques: readonly (infer U)[] } ? Columns<U> : never);
type FieldMap<F> = {
  [K in keyof F as F[K] extends { column: infer S extends string } ? S : never]: K;
};
type FieldTuple<F, K extends readonly string[]> = { [I in keyof K]: F[K[I] & keyof F] };
type ModelKeys<C extends Database, M extends Model<C>, S = Models<C>[M]['storage']> =
  S extends { table: infer T extends keyof Tables<C>, fields: infer F }
    ? FieldTuple<FieldMap<F>, Keys<Tables<C>[T]>> : never;
type MissingKey<C extends Database, M extends Model<C>, K> = M extends unknown
  ? K extends ModelKeys<C, M> ? never : M : never;
type CommonKey<C extends Database, M extends Model<C>, K = ModelKeys<C, M>> =
  K extends readonly Common<C, M>[] ? [MissingKey<C, M, K>] extends [never] ? K : never : never;

export type Shared<C extends Database, M extends Model<C>> = {
  readonly modelName: M;
  where<F extends Where<C, M>>(filter: Exact<F, Where<C, M>>): {
    all(): PromiseLike<Row<C, M>[]>;
    select<K extends keyof Row<C, M>>(key: K): {
      all(): PromiseLike<(K extends unknown ? Pick<Row<C, M>, K> : never)[]>;
    };
    updateAndCount<U extends Update<C, M>>(data: Exact<U, Update<C, M>>): PromiseLike<number>;
    deleteAndCount(): PromiseLike<number>;
  };
  create<D extends Create<C, M>>(data: Exact<D, Create<C, M>>): PromiseLike<Row<C, M>>;
  upsert<D extends Create<C, M>, U extends Update<C, M>>(args: {
    create: Exact<D, Create<C, M>>;
    update: Exact<U, Update<C, M>>;
    conflictOn: CommonKey<C, M>;
  }): PromiseLike<Row<C, M>>;
};
