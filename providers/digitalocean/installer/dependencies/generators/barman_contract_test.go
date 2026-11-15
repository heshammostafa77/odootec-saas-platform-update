// Calls the release's real lifecycle hook with a fake ObjectStore reader.
package operator
import (
 "context"
 "encoding/json"
 "os"
 "testing"
 cnpgv1 "github.com/cloudnative-pg/cloudnative-pg/api/v1"
 bv1 "github.com/cloudnative-pg/plugin-barman-cloud/api/v1"
 "github.com/cloudnative-pg/plugin-barman-cloud/internal/cnpgi/operator/config"
 "github.com/cloudnative-pg/cnpg-i/pkg/lifecycle"
 "github.com/spf13/viper"
 "k8s.io/apimachinery/pkg/runtime"
 "sigs.k8s.io/controller-runtime/pkg/client/fake"
)
func TestInstallerPluginContract(t *testing.T) {
 read:=func(name string) []byte {b,e:=os.ReadFile(os.Getenv(name));if e!=nil {t.Fatal(e)};return b}
 var c cnpgv1.Cluster;if e:=json.Unmarshal(read("CONTRACT_CLUSTER"),&c);e!=nil {t.Fatal(e)}
 var store bv1.ObjectStore;if e:=json.Unmarshal(read("CONTRACT_STORE"),&store);e!=nil {t.Fatal(e)}
 scheme:=runtime.NewScheme();bv1.AddKnownTypes(scheme)
 impl:=LifecycleImplementation{Client:fake.NewClientBuilder().WithScheme(scheme).WithObjects(&store).Build()}
 viper.Set("sidecar-image",os.Getenv("CONTRACT_PLUGIN_IMAGE"))
 request:=&lifecycle.OperatorLifecycleRequest{ObjectDefinition:read("CONTRACT_BASE_POD")}
 response,e:=impl.reconcilePod(context.Background(),&c,request,config.NewFromCluster(&c));if e!=nil {t.Fatal(e)}
 if e=os.WriteFile(os.Getenv("CONTRACT_PLUGIN_PATCH"),response.JsonPatch,0600);e!=nil {t.Fatal(e)}
}
