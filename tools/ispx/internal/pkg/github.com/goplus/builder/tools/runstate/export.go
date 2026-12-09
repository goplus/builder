// export by github.com/goplus/ixgo/cmd/qexp

package runstate

import (
	q "github.com/goplus/builder/tools/runstate"

	"go/constant"
	"reflect"

	"github.com/goplus/ixgo"
)

func init() {
	ixgo.RegisterPackage(&ixgo.Package{
		Name: "runstate",
		Path: "github.com/goplus/builder/tools/runstate",
		Deps: map[string]string{
			"github.com/goplus/builder/tools/runstate/store": "store",
		},
		Interfaces: map[string]reflect.Type{},
		NamedTypes: map[string]reflect.Type{},
		AliasTypes: map[string]reflect.Type{},
		Vars: map[string]reflect.Value{
			"ErrLimitExceeded": reflect.ValueOf(&q.ErrLimitExceeded),
			"ErrUnavailable":   reflect.ValueOf(&q.ErrUnavailable),
		},
		Funcs: map[string]reflect.Value{
			"Delete": reflect.ValueOf(q.Delete),
			"Get":    reflect.ValueOf(q.Get),
			"Set":    reflect.ValueOf(q.Set),
		},
		TypedConsts: map[string]ixgo.TypedConst{},
		UntypedConsts: map[string]ixgo.UntypedConst{
			"GopPackage": {Typ: "untyped bool", Value: constant.MakeBool(bool(q.GopPackage))},
		},
	})
}
