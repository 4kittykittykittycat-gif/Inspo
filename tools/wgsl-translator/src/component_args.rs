//! GLSL permits a component such as v.y as an out/inout argument. WGSL
//! forbids taking its address, even though a store to the component is valid.
//! Use GLSL's copy-in/copy-out semantics with a scalar local at the call site.
use naga::{valid::FunctionInfo, Arena, Block, Expression, Handle, LocalVariable, Range, Statement, Type, TypeInner, UniqueArena};

struct Rewriter<'a> {
    types: &'a mut UniqueArena<Type>,
    locals: &'a mut Arena<LocalVariable>,
    exprs: &'a mut Arena<Expression>,
    info: &'a FunctionInfo,
}

impl Rewriter<'_> {
    fn copy(&mut self, block: &mut Block, from: Handle<Expression>, to: Handle<Expression>) {
        let span = self.exprs.get_span(from);
        let value = self.exprs.append(Expression::Load { pointer: from }, span);
        block.push(Statement::Emit(Range::new_from_bounds(value, value)), span);
        block.push(Statement::Store { pointer: to, value }, span);
    }

    fn rewrite(&mut self, block: &mut Block) {
        // Insert around the original statement, keeping its result in the same scope.
        for index in (0..block.len()).rev() {
            match &mut block[index] {
                Statement::Block(inner) => self.rewrite(inner),
                Statement::If { accept, reject, .. } => {
                    self.rewrite(accept);
                    self.rewrite(reject);
                }
                Statement::Switch { cases, .. } => {
                    for case in cases { self.rewrite(&mut case.body); }
                }
                Statement::Loop { body, continuing, .. } => {
                    self.rewrite(body);
                    self.rewrite(continuing);
                }
                Statement::Call { arguments, .. } => {
                    let mut before = Block::new();
                    let mut after = Block::new();
                    for arg in arguments {
                        // An array or struct field has a regular Pointer. A vector component
                        // is a scalar ValuePointer, including a dynamic index into a vector.
                        let TypeInner::ValuePointer { size: None, scalar, .. } =
                            *self.info[*arg].ty.inner_with(self.types) else { continue };
                        let span = self.exprs.get_span(*arg);
                        let ty = self.types.insert(Type { name: None, inner: TypeInner::Scalar(scalar) }, span);
                        let temp = self.locals.append(LocalVariable { name: None, ty, init: None }, span);
                        let ptr = self.exprs.append(Expression::LocalVariable(temp), span);
                        self.copy(&mut before, *arg, ptr);
                        self.copy(&mut after, ptr, *arg);
                        *arg = ptr;
                    }
                    if !before.is_empty() {
                        block.splice(index + 1..index + 1, after);
                        block.splice(index..index, before);
                    }
                }
                _ => {}
            }
        }
    }
}

pub(super) fn lower(module: &mut naga::Module, info: &naga::valid::ModuleInfo) {
    let mut lower = |func: &mut naga::Function, fi: &FunctionInfo| {
        Rewriter {
            types: &mut module.types,
            locals: &mut func.local_variables,
            exprs: &mut func.expressions,
            info: fi,
        }.rewrite(&mut func.body);
    };
    for (id, func) in module.functions.iter_mut() {
        lower(func, &info[id]);
    }
    for (i, entry) in module.entry_points.iter_mut().enumerate() {
        lower(&mut entry.function, info.get_entry_point(i));
    }
}
